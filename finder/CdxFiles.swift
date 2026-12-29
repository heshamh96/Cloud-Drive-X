// Puts cdx drives under Locations in Finder. macOS keeps the local copies and
// asks this extension for files; the drive's cdx worker does the online work.
import CryptoKit
import FileProvider
import UniformTypeIdentifiers

typealias ID = NSFileProviderItemIdentifier

struct Node: Decodable {
    let id, parent, name, ver: String
    let dir, kept, here, full: Bool
    let part: Bool? // missing from an older cdx that still runs
    let size, seq: Int64
    let mod: String
}

private let dates: ISO8601DateFormatter = {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return f
}()
private let wholeDates = ISO8601DateFormatter()

let actions = "net.meta-thinking.cloud-drive-x."

func wire(_ id: ID) -> String { id == .rootContainer ? "root" : id.rawValue }
func local(_ id: String) -> ID { id == "root" ? .rootContainer : ID(id) }

/// Where Finder moves what is deleted. It is always empty: what goes in is deleted
/// online, and stays in the trash of the online drive. Without it, deleting in Finder fails.
final class Trash: NSObject, NSFileProviderItem, NSFileProviderEnumerator {
    let itemIdentifier = ID.trashContainer, parentItemIdentifier = ID.rootContainer, filename = "Trash", contentType = UTType.folder
    let capabilities: NSFileProviderItemCapabilities = [.allowsReading, .allowsContentEnumerating, .allowsAddingSubItems]
    let itemVersion = NSFileProviderItemVersion(contentVersion: Data("1".utf8), metadataVersion: Data("1".utf8))
    func invalidate() {}
    func enumerateItems(for o: NSFileProviderEnumerationObserver, startingAt page: NSFileProviderPage) { o.finishEnumerating(upTo: nil) }
    func enumerateChanges(for o: NSFileProviderChangeObserver, from a: NSFileProviderSyncAnchor) { o.finishEnumeratingChanges(upTo: a, moreComing: false) }
    func currentSyncAnchor(completionHandler c: @escaping (NSFileProviderSyncAnchor?) -> Void) { c(NSFileProviderSyncAnchor(Data("1".utf8))) }
}

final class Item: NSObject, NSFileProviderItem, NSFileProviderItemDecorating {
    let n: Node
    init(_ n: Node) { self.n = n }
    var itemIdentifier: ID { local(n.id) }
    var parentItemIdentifier: ID { n.id == "root" ? .rootContainer : local(n.parent) }
    var filename: String { n.id == "root" ? "cdx" : n.name }
    var contentType: UTType {
        if n.dir { return .folder }
        return UTType(filenameExtension: (n.name as NSString).pathExtension, conformingTo: .data) ?? .data
    }
    var documentSize: NSNumber? { n.dir || n.size < 0 ? nil : NSNumber(value: n.size) }
    var contentModificationDate: Date? { n.id == "root" ? nil : dates.date(from: n.mod) ?? wholeDates.date(from: n.mod) }
    var capabilities: NSFileProviderItemCapabilities {
        if n.id == "root" { return [.allowsReading, .allowsContentEnumerating, .allowsAddingSubItems] }
        var c: NSFileProviderItemCapabilities = [.allowsReading, .allowsRenaming, .allowsReparenting, .allowsTrashing, .allowsDeleting]
        // Google Docs are exported when read and can't be written back.
        if n.dir { c.formUnion([.allowsContentEnumerating, .allowsAddingSubItems]) } else if n.size >= 0 { c.insert(.allowsWriting) }
        return c
    }
    var itemVersion: NSFileProviderItemVersion {
        NSFileProviderItemVersion(contentVersion: Data(n.ver.utf8), metadataVersion: Data("\(n.seq).\(n.full).\(n.part ?? false).3".utf8))
    }
    // A check for what is all on this Mac, a hollow one for a folder that is partly.
    // The rest gets Apple's own cloud.
    var decorations: [NSFileProviderItemDecorationIdentifier]? {
        n.id == "root" ? nil : n.full ? [.init(actions + "ondevice")] : n.part == true ? [.init(actions + "partly")] : nil
    }
    var userInfo: [AnyHashable: Any]? { ["kept": n.kept, "here": n.here, "full": n.full, "drive": n.id == "root"] }
    var contentPolicy: NSFileProviderContentPolicy { n.kept ? .downloadEagerlyAndKeepDownloaded : .inherited }
}

struct Page: Decodable { let items: [Node]; let gone: [String]?; let anchor: String; let more: Bool }
struct Problem: Decodable { let code, error: String; let item: Node? }
struct Modified: Decodable { let item: Node; let refetch: Bool }

func translate(_ error: Error) -> Error {
    guard error is SocketError else { return error }
    return NSFileProviderError(.serverUnreachable)
}

final class Drive {
    let name: String
    init(_ name: String) { self.name = name }

    func call(_ c: Call = Call(), _ method: String, _ path: String, _ query: [String: String] = [:],
              data: Data? = nil, send: URL? = nil, save: URL? = nil, progress: Progress? = nil) throws -> Reply {
        let r = try c.run(name, method, path, query, data: data, send: send, save: save, progress: progress)
        if r.status == 200 { return r }
        guard let p = try? JSONDecoder().decode(Problem.self, from: r.body) else { throw NSFileProviderError(.cannotSynchronize) }
        switch (p.code, p.item) {
        case ("missing", _): throw NSFileProviderError(.noSuchItem)
        case ("paused", _): // macOS keeps the change and tries again
            throw NSError(domain: NSFileProviderErrorDomain, code: NSFileProviderError.serverUnreachable.rawValue,
                          userInfo: [NSLocalizedDescriptionKey: "Syncing is paused. Resume it in Cloud-Drive-X."])
        case ("offline", _):
            throw NSError(domain: NSFileProviderErrorDomain, code: NSFileProviderError.serverUnreachable.rawValue,
                          userInfo: [NSLocalizedDescriptionKey: "There is no internet connection. The change is sent when it is back."])
        case ("cancelled", _): throw CocoaError(.userCancelled)
        case ("exists", let n?): throw NSError.fileProviderErrorForCollision(with: Item(n))
        case ("changed", let n?): throw NSError.fileProviderErrorForRejectedDeletion(of: Item(n))
        case ("expired", _): throw NSFileProviderError(.syncAnchorExpired)
        default: throw NSError(domain: NSFileProviderErrorDomain, code: NSFileProviderError.cannotSynchronize.rawValue,
                               userInfo: [NSLocalizedDescriptionKey: p.error])
        }
    }

    func get<T: Decodable>(_ t: T.Type, _ path: String, _ query: [String: String] = [:]) throws -> T {
        try JSONDecoder().decode(t, from: call("GET", path, query).body)
    }

    func call(_ method: String, _ path: String, _ query: [String: String] = [:], data: Data? = nil) throws -> Reply {
        try call(Call(), method, path, query, data: data)
    }
}

let work = DispatchQueue(label: "cdx", qos: .userInitiated, attributes: .concurrent)

final class Lister: NSObject, NSFileProviderEnumerator {
    let drive: Drive, id: ID
    init(_ d: Drive, _ i: ID) { drive = d; id = i }
    func invalidate() {}

    func enumerateItems(for o: NSFileProviderEnumerationObserver, startingAt page: NSFileProviderPage) {
        // The working set starts empty: macOS learns about items by opening folders.
        guard id != .workingSet else { o.finishEnumerating(upTo: nil); return }
        work.async {
            do {
                let from = Int(String(decoding: page.rawValue, as: UTF8.self)) ?? 0
                let p = try self.drive.get(Page.self, "/fp/children", ["id": wire(self.id), "from": String(from)])
                o.didEnumerate(p.items.map(Item.init))
                o.finishEnumerating(upTo: p.more ? NSFileProviderPage(Data(String(from + p.items.count).utf8)) : nil)
            } catch { o.finishEnumeratingWithError(translate(error)) }
        }
    }

    func enumerateChanges(for o: NSFileProviderChangeObserver, from a: NSFileProviderSyncAnchor) {
        work.async {
            do {
                let p = try self.drive.get(Page.self, "/fp/changes", ["since": String(decoding: a.rawValue, as: UTF8.self)])
                if !p.items.isEmpty { o.didUpdate(p.items.map(Item.init)) }
                if let g = p.gone, !g.isEmpty { o.didDeleteItems(withIdentifiers: g.map(local)) }
                o.finishEnumeratingChanges(upTo: NSFileProviderSyncAnchor(Data(p.anchor.utf8)), moreComing: p.more)
            } catch { o.finishEnumeratingWithError(translate(error)) }
        }
    }

    func currentSyncAnchor(completionHandler c: @escaping (NSFileProviderSyncAnchor?) -> Void) {
        work.async { c((try? self.drive.get(Page.self, "/fp/changes"))?.anchor.data(using: .utf8).map { NSFileProviderSyncAnchor($0) }) }
    }
}

/// Two downloads never write the same file.
final class Busy {
    private let lock = NSLock()
    private var names = Set<String>()
    func begin(_ n: String) -> Bool { lock.lock(); defer { lock.unlock() }; return names.insert(n).inserted }
    func end(_ n: String) { lock.lock(); names.remove(n); lock.unlock() }
}

/// Collects one of macOS's own lists, such as the files on this Mac.
final class Collector: NSObject, NSFileProviderEnumerationObserver {
    private var items: [NSFileProviderItem] = []
    private let source: NSFileProviderEnumerator, done: ([NSFileProviderItem]?) -> Void
    init(_ s: NSFileProviderEnumerator, _ d: @escaping ([NSFileProviderItem]?) -> Void) { source = s; done = d }
    func start() { source.enumerateItems(for: self, startingAt: NSFileProviderPage(Data())) }
    func didEnumerate(_ i: [NSFileProviderItemProtocol]) { items += i }
    func finishEnumerating(upTo p: NSFileProviderPage?) {
        if let p { source.enumerateItems(for: self, startingAt: p) } else { source.invalidate(); done(items) }
    }
    func finishEnumeratingWithError(_ e: Error) { source.invalidate(); done(nil) }
}

@objc(CdxFiles) final class CdxFiles: NSObject, NSFileProviderReplicatedExtension, NSFileProviderCustomAction {
    let drive: Drive, manager: NSFileProviderManager?
    private static let busy = Busy()

    init(domain: NSFileProviderDomain) {
        drive = Drive(domain.identifier.rawValue)
        manager = NSFileProviderManager(for: domain)
        super.init()
        if let dir = try? manager?.temporaryDirectoryURL() { Part.clean(dir) }
        materializedItemsDidChange {}
        pendingItemsDidChange {}
    }

    func invalidate() {}

    /// Runs a job that Finder can show the progress of and cancel.
    private func job(_ f: @escaping (Call, Progress) -> Void) -> Progress {
        let p = Progress(totalUnitCount: 1), c = Call()
        p.cancellationHandler = { c.cancel() }
        work.async { f(c, p); if !p.isCancelled { p.completedUnitCount = p.totalUnitCount } }
        return p
    }

    private func decode<T: Decodable>(_ t: T.Type, _ d: Data) throws -> T { try JSONDecoder().decode(t, from: d) }

    func item(for id: ID, request: NSFileProviderRequest, completionHandler done: @escaping (NSFileProviderItem?, Error?) -> Void) -> Progress {
        job { _, _ in
            guard id != .trashContainer else { done(Trash(), nil); return }
            do { done(Item(try self.drive.get(Node.self, "/fp/item", ["id": wire(id)])), nil) } catch { done(nil, translate(error)) }
        }
    }

    /// Where a file is collected. All drives share the folder, and a file that is
    /// shared between two accounts has the same ID in both.
    private func part(_ m: NSFileProviderManager, _ id: ID) throws -> URL {
        let name = SHA256.hash(data: Data((drive.name + "/" + wire(id)).utf8)).map { String(format: "%02x", $0) }.joined()
        return try m.temporaryDirectoryURL().appendingPathComponent(name + ".part")
    }

    func fetchContents(for id: ID, version: NSFileProviderItemVersion?, request: NSFileProviderRequest,
                       completionHandler done: @escaping (URL?, NSFileProviderItem?, Error?) -> Void) -> Progress {
        job { c, p in
            do {
                guard let m = self.manager else { throw NSFileProviderError(.providerNotFound) }
                // The same place each time, so that a download goes on where it broke off.
                let part = try self.part(m, id)
                guard Self.busy.begin(part.path) else { throw NSFileProviderError(.serverUnreachable) }
                defer { Self.busy.end(part.path) }
                do {
                    var r = Reply(), before: String?
                    while true {
                        let ask = ["id": wire(id), "auto": request.isSystemRequest ? "1" : "0"].merging(Part.query(part)) { a, _ in a }
                        r = try self.drive.call(c, "GET", "/fp/contents", ask, save: part, progress: p)
                        // A damaged file comes again. If the same arrives twice, that is
                        // what the cloud has, and its checksum is wrong.
                        guard let sum = r.headers["x-sum"], let own = try Part.differs(part, from: sum), own != before else { break }
                        before = own
                        try FileManager.default.removeItem(at: part)
                    }
                    guard let h = r.headers["x-item"], let d = Data(base64Encoded: h) else { throw SocketError.broken }
                    let item = Item(try self.decode(Node.self, d))
                    let to = part.deletingLastPathComponent().appendingPathComponent(UUID().uuidString)
                    Part.unmark(part)
                    try FileManager.default.moveItem(at: part, to: to)
                    done(to, item, nil)
                } catch {
                    if p.isCancelled { throw CocoaError(.userCancelled) }
                    // A break has no reason in it. The drive knows whether the user stopped it.
                    if error is SocketError { _ = try self.drive.call("GET", "/fp/why", ["id": wire(id)]) }
                    throw error
                }
            } catch {
                // Whoever stops a download may ask for it again. Only a full disk needs the room at once.
                if let e = error as? CocoaError, e.code == .fileWriteOutOfSpace, let m = self.manager, let part = try? self.part(m, id) {
                    try? FileManager.default.removeItem(at: part)
                }
                done(nil, nil, translate(error))
            }
        }
    }

    /// Files that only mean something on this Mac.
    private static func skip(_ t: NSFileProviderItem) -> Bool {
        let n = t.filename
        return n == ".DS_Store" || n == ".localized" || n == "Icon\r" || n.hasPrefix("._") || t.contentType == .symbolicLink || t.contentType == .aliasFile
    }

    private static func date(_ d: Date??) -> String? { (d ?? nil).map { String(Int64($0.timeIntervalSince1970 * 1000)) } }

    func createItem(basedOn t: NSFileProviderItem, fields: NSFileProviderItemFields, contents: URL?, options: NSFileProviderCreateItemOptions,
                    request: NSFileProviderRequest, completionHandler done: @escaping (NSFileProviderItem?, NSFileProviderItemFields, Bool, Error?) -> Void) -> Progress {
        job { c, p in
            do {
                if Self.skip(t) { throw NSFileProviderError(.excludedFromSync) }
                let dir = t.contentType?.conforms(to: .directory) ?? false
                var q = ["parent": wire(t.parentItemIdentifier), "name": t.filename, "dir": dir ? "1" : "0"]
                q["mod"] = Self.date(t.contentModificationDate)
                let r = try self.drive.call(c, "POST", "/fp/create", q, send: dir ? nil : contents, progress: p)
                done(Item(try self.decode(Node.self, r.body)), [], false, nil)
            } catch { done(nil, [], false, translate(error)) }
        }
    }

    func modifyItem(_ i: NSFileProviderItem, baseVersion: NSFileProviderItemVersion, changedFields f: NSFileProviderItemFields, contents: URL?,
                    options: NSFileProviderModifyItemOptions, request: NSFileProviderRequest,
                    completionHandler done: @escaping (NSFileProviderItem?, NSFileProviderItemFields, Bool, Error?) -> Void) -> Progress {
        job { c, p in
            do {
                if f.contains(.parentItemIdentifier), i.parentItemIdentifier == .trashContainer {
                    _ = try self.drive.call(c, "POST", "/fp/delete", ["id": wire(i.itemIdentifier), "recursive": "1"])
                    done(nil, [], false, nil)
                    return
                }
                var q = ["id": wire(i.itemIdentifier)]
                if f.contains(.filename) { q["name"] = i.filename }
                if f.contains(.parentItemIdentifier) { q["parent"] = wire(i.parentItemIdentifier) }
                if f.contains(.contentModificationDate) || contents != nil { q["mod"] = Self.date(i.contentModificationDate) }
                let send = f.contains(.contents) ? contents : nil
                if send != nil { q["contents"] = "1"; q["base"] = String(decoding: baseVersion.contentVersion, as: UTF8.self) }
                let r = try self.drive.call(c, "POST", "/fp/modify", q, send: send, progress: p)
                let m = try self.decode(Modified.self, r.body)
                done(Item(m.item), [], m.refetch, nil)
            } catch { done(nil, [], false, translate(error)) }
        }
    }

    func deleteItem(identifier: ID, baseVersion: NSFileProviderItemVersion, options: NSFileProviderDeleteItemOptions,
                    request: NSFileProviderRequest, completionHandler done: @escaping (Error?) -> Void) -> Progress {
        job { c, _ in
            do {
                let q = ["id": wire(identifier), "recursive": options.contains(.recursive) ? "1" : "0",
                         "base": String(decoding: baseVersion.contentVersion, as: UTF8.self)]
                _ = try self.drive.call(c, "POST", "/fp/delete", q)
                done(nil)
            } catch { done(translate(error)) }
        }
    }

    /// A right-click action, defined in Info.plist. cdx runs it, as this extension may not start programs.
    func performAction(identifier: NSFileProviderExtensionActionIdentifier, onItemsWithIdentifiers ids: [ID],
                       completionHandler done: @escaping (Error?) -> Void) -> Progress {
        job { c, _ in
            do {
                let d = try JSONEncoder().encode(ids.map(wire))
                _ = try self.drive.call(c, "POST", "/fp/action", ["name": String(identifier.rawValue.dropFirst(actions.count))], data: d)
                done(nil)
            } catch { done(translate(error)) }
        }
    }

    func enumerator(for id: ID, request: NSFileProviderRequest) throws -> NSFileProviderEnumerator {
        if id == .trashContainer { return Trash() }
        return Lister(drive, id)
    }

    func materializedItemsDidChange(completionHandler done: @escaping () -> Void) {
        guard let m = manager else { done(); return }
        if let dir = try? m.temporaryDirectoryURL() { Part.clean(dir) }
        Collector(m.enumeratorForMaterializedItems()) { items in
            if let items, let d = try? JSONEncoder().encode(items.filter { $0.contentType != .folder }.map { wire($0.itemIdentifier) }) {
                _ = try? self.drive.call("POST", "/fp/present", data: d)
            }
            done()
        }.start()
    }

    func pendingItemsDidChange(completionHandler done: @escaping () -> Void) {
        guard let m = manager else { done(); return }
        Collector(m.enumeratorForPendingItems()) { items in
            // macOS also lists what it is fetching, such as a folder being opened.
            if let items {
                let ours = items.filter { !($0.isDownloading == true || $0.contentType == .folder && $0.isUploaded == true) }
                _ = try? self.drive.call("POST", "/fp/pending", ["count": String(ours.count)])
            }
            done()
        }.start()
    }
}
