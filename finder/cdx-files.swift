// Registers cdx drives with macOS. macOS only accepts this from a program
// inside the app that holds the extension, so cdx runs this one.
import AppKit
import FileProvider
import ServiceManagement
import UserNotifications

func stop(_ m: String) -> Never { FileHandle.standardError.write(Data((m + "\n").utf8)); exit(1) }

/// Waits for one of Apple's callbacks.
func wait<T>(_ f: (@escaping (T) -> Void) -> Void) -> T {
    let s = DispatchSemaphore(value: 0)
    var out: T?
    f { out = $0; s.signal() }
    s.wait()
    return out!
}
func check(_ what: String, _ e: Error?) { if let e { stop("\(what): \(e.localizedDescription) [\((e as NSError).domain) \((e as NSError).code)]") } }

let args = Array(CommandLine.arguments.dropFirst())
guard args.count >= 2 else { stop("usage: cdx-files add|signal|pause|remove|evict|download|here <account> ...") }

/// Messages and questions of the right-click menu. Shown from here they carry
/// the app's name and icon; from a script they would be Script Editor's.
func front() { NSApplication.shared.setActivationPolicy(.accessory); NSApp.activate(ignoringOtherApps: true) }
switch args[0] {
case "notify":
    let c = UNUserNotificationCenter.current()
    let (allowed, _): (Bool, Error?) = wait { d in c.requestAuthorization(options: [.alert]) { d(($0, $1)) } }
    guard allowed else { exit(0) } // the user turned them off
    let m = UNMutableNotificationContent()
    m.title = "Cloud-Drive-X"
    m.body = args[1]
    // One at a time: a new message replaces the last.
    check("notify", wait { d in c.add(UNNotificationRequest(identifier: "cdx", content: m, trigger: nil)) { d($0) } })
    exit(0)
case "ask":
    guard args.count == 4 else { stop("ask needs a title, a text and a button") }
    front()
    let a = NSAlert()
    a.alertStyle = .warning
    a.messageText = args[1]
    a.informativeText = args[2]
    a.addButton(withTitle: "Cancel")
    a.addButton(withTitle: args[3]).hasDestructiveAction = true
    if a.runModal() == .alertSecondButtonReturn { print("yes") }
    exit(0)
case "login-status": // of a file in LaunchAgents: people can turn it off in System Settings
    switch SMAppService.statusForLegacyPlist(at: URL(fileURLWithPath: args[1])) {
    case .requiresApproval: print("blocked")
    case .enabled: print("on")
    default: print("unknown")
    }
    exit(0)
case "login-settings":
    SMAppService.openSystemSettingsLoginItems()
    exit(0)
case "folder":
    front()
    let p = NSOpenPanel()
    p.message = args[1]
    p.prompt = "Choose"
    p.canChooseFiles = false
    p.canChooseDirectories = true
    p.canCreateDirectories = true
    if p.runModal() == .OK, let u = p.url { print(u.path) }
    exit(0)
default: break
}

final class Lister: NSObject, NSFileProviderEnumerationObserver {
    private var items: [NSFileProviderItem] = [], done: (([NSFileProviderItem], Error?) -> Void)?
    private let source: NSFileProviderEnumerator
    init(_ s: NSFileProviderEnumerator) { source = s }
    func run(_ d: @escaping ([NSFileProviderItem], Error?) -> Void) { done = d; source.enumerateItems(for: self, startingAt: NSFileProviderPage(Data())) }
    func didEnumerate(_ i: [NSFileProviderItemProtocol]) { items += i }
    func finishEnumerating(upTo p: NSFileProviderPage?) {
        if let p { source.enumerateItems(for: self, startingAt: p) } else { source.invalidate(); done?(items, nil) }
    }
    func finishEnumeratingWithError(_ e: Error) { source.invalidate(); done?([], e) }
}

let id = NSFileProviderDomainIdentifier(args[1])
let (domains, listError): ([NSFileProviderDomain], Error?) = wait { d in NSFileProviderManager.getDomainsWithCompletionHandler { d(($0, $1)) } }
check("list", listError)
let known = domains.first { $0.identifier == id }

func manager(_ d: NSFileProviderDomain) -> NSFileProviderManager {
    guard let m = NSFileProviderManager(for: d) else { stop("macOS does not know this app") }
    return m
}
func signal(_ m: NSFileProviderManager) {
    for e in [NSFileProviderError(.serverUnreachable), NSFileProviderError(.cannotSynchronize)] {
        let _: Error? = wait { d in m.signalErrorResolved(e) { d($0) } }
    }
    check("signal", wait { d in m.signalEnumerator(for: .workingSet) { d($0) } })
}

switch args[0] {
case "add":
    guard args.count == 3 else { stop("add needs a name") }
    // Adding a known drive under another name renames it; local copies stay.
    let same = known?.displayName == args[2]
    let d = same ? known! : NSFileProviderDomain(identifier: id, displayName: args[2])
    if !same { check("add", wait { r in NSFileProviderManager.add(d) { r($0) } }) }
    let m = manager(d)
    let _: Error? = wait { r in m.reconnect { r($0) } }
    let (url, e): (URL?, Error?) = wait { r in m.getUserVisibleURL(for: .rootContainer) { r(($0, $1)) } }
    guard let url else { check("folder", e); stop("macOS gave no folder") }
    print(url.path)
case "signal":
    guard let known else { stop("not in Finder") }
    signal(manager(known))
case "pause":
    if let known { check("pause", wait { r in manager(known).disconnect(reason: "Stopped. Start it again in Cloud-Drive-X.") { r($0) } }) }
case "here":
    // What macOS has on this Mac. It reports changes only, so cdx asks at the start.
    guard let known else { stop("not in Finder") }
    let l = Lister(manager(known).enumeratorForMaterializedItems())
    let (items, e): ([NSFileProviderItem], Error?) = wait { d in l.run { d(($0, $1)) } }
    check("here", e)
    for i in items where i.contentType != .folder {
        // The list also names files that are only partly here; those have no contents on disk yet.
        let u: URL? = wait { r in manager(known).getUserVisibleURL(for: i.itemIdentifier) { u, _ in r(u) } }
        var s = stat()
        if let u, lstat(u.path, &s) == 0, s.st_flags & UInt32(SF_DATALESS) == 0 { print(i.itemIdentifier.rawValue) }
    }
case "remove":
    if let known {
        // Changes that never reached the online drive are kept in a folder.
        let (left, e): (URL?, Error?) = wait { r in NSFileProviderManager.remove(known, mode: .preserveDirtyUserData) { r(($0, $1)) } }
        check("remove", e)
        if let left { print(left.path) }
    }
    let (now, e): ([NSFileProviderDomain], Error?) = wait { d in NSFileProviderManager.getDomainsWithCompletionHandler { d(($0, $1)) } }
    check("list", e)
    if now.contains(where: { $0.identifier == id }) { stop("macOS still shows this drive; try again") }
case "download":
    // Apple's own request call may wait for hours; reading a file never does.
    guard let known else { stop("not in Finder") }
    let m = manager(known), out = NSLock()
    let ids = Array(args.dropFirst(2)), next = DispatchSemaphore(value: 4), all = DispatchGroup()
    for i in ids {
        next.wait()
        let get = { (tries: Int) -> Bool in
            for t in 0..<tries {
                if t > 0 { usleep(500_000) } // macOS is still opening the folder it is in
                let u: URL? = wait { r in m.getUserVisibleURL(for: NSFileProviderItemIdentifier(i)) { u, _ in r(u) } }
                guard let u else { continue }
                if (try? FileManager.default.contentsOfDirectory(atPath: u.path)) != nil { return true }
                if let f = try? FileHandle(forReadingFrom: u), (try? f.read(upToCount: 1)) != nil { return true }
            }
            return false
        }
        DispatchQueue.global().async(group: all) {
            if get(20) { out.lock(); print(i); out.unlock() }
            next.signal()
        }
    }
    all.wait()
case "evict":
    guard let known else { stop("not in Finder") }
    let m = manager(known), end = Date().addingTimeInterval(10)
    var left = Array(args.dropFirst(2))
    while true {
        left = left.filter { i in
            let e: Error? = wait { r in m.evictItem(identifier: NSFileProviderItemIdentifier(i)) { r($0) } }
            if e == nil { print(i) } else { FileHandle.standardError.write(Data("\(i): \(e!)\n".utf8)) }
            return e != nil
        }
        if left.isEmpty || Date() > end { break }
        usleep(500_000) // in use, or its kept mark was only just removed
    }
default: stop("unknown command")
}
