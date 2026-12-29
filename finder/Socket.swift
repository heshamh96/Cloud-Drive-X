// Talks to a drive's cdx worker over its private socket.
import CryptoKit
import Foundation

/// The real home folder; a sandboxed extension gets its own by default.
let home = String(cString: getpwuid(getuid()).pointee.pw_dir)

struct Reply {
    var status = 0
    var headers: [String: String] = [:]
    var body = Data()
}

enum SocketError: Error { case offline, broken }

final class Call {
    private let lock = NSLock()
    private var fd: Int32 = -1
    private var cancelled = false

    func cancel() {
        lock.lock(); defer { lock.unlock() }
        cancelled = true
        if fd >= 0 { shutdown(fd, SHUT_RDWR) }
    }

    /// Sends one request. `send` is streamed as the body, `save` receives a successful reply's body.
    /// A reply that begins later in the file (x-from) is added to what `save` holds already.
    func run(_ drive: String, _ method: String, _ path: String, _ query: [String: String] = [:],
             data: Data? = nil, send: URL? = nil, save: URL? = nil, progress: Progress? = nil) throws -> Reply {
        let s = socket(AF_UNIX, SOCK_STREAM, 0)
        guard s >= 0 else { throw SocketError.offline }
        lock.lock(); fd = s; let stop = cancelled; lock.unlock()
        defer { lock.lock(); fd = -1; lock.unlock(); close(s) }
        if stop { throw CocoaError(.userCancelled) }
        var noSignal: Int32 = 1
        setsockopt(s, SOL_SOCKET, SO_NOSIGPIPE, &noSignal, 4)
        var addr = sockaddr_un()
        addr.sun_family = sa_family_t(AF_UNIX)
        let sock = home + "/.config/cdx/run/\(drive).sock"
        guard sock.utf8.count < MemoryLayout.size(ofValue: addr.sun_path) else { throw SocketError.offline }
        withUnsafeMutableBytes(of: &addr.sun_path) { $0.copyBytes(from: sock.utf8) }
        let ok = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(s, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) }
        }
        guard ok == 0 else { throw SocketError.offline }

        var url = URLComponents()
        url.path = path
        url.queryItems = query.map { URLQueryItem(name: $0, value: $1) }
        // URLComponents leaves + alone, which servers read as a space.
        let target = url.string!.replacingOccurrences(of: "+", with: "%2B")
        let input = try send.map { try FileHandle(forReadingFrom: $0) }
        defer { try? input?.close() }
        var length = UInt64(data?.count ?? 0)
        if let input { length = try input.seekToEnd(); try input.seek(toOffset: 0) }
        try write(s, Data("\(method) \(target) HTTP/1.0\r\nHost: cdx\r\nContent-Length: \(length)\r\n\r\n".utf8))
        if let data { try write(s, data) }
        if let input {
            progress?.totalUnitCount = Int64(max(length, 1))
            while let part = try input.read(upToCount: 1 << 20), !part.isEmpty {
                // An early answer (such as "already exists") closes the other side.
                do { try write(s, part) } catch { break }
                progress?.completedUnitCount += Int64(part.count)
            }
        }

        var reply = Reply(), head = Data()
        var buf = [UInt8](repeating: 0, count: 1 << 18)
        let end = Data("\r\n\r\n".utf8)
        while head.range(of: end) == nil {
            let n = read(s, &buf, buf.count)
            guard n > 0 else { throw SocketError.broken }
            head.append(buf, count: n)
        }
        let split = head.range(of: end)!
        let lines = String(decoding: head[..<split.lowerBound], as: UTF8.self).components(separatedBy: "\r\n")
        reply.status = Int(lines[0].split(separator: " ").dropFirst().first ?? "") ?? 0
        for l in lines.dropFirst() {
            if let c = l.firstIndex(of: ":") { reply.headers[l[..<c].lowercased()] = l[l.index(after: c)...].trimmingCharacters(in: .whitespaces) }
        }
        var output: FileHandle?, at: UInt64 = 0
        if let save, reply.status == 200 {
            at = reply.headers["x-from"].flatMap { UInt64($0) } ?? 0
            if at == 0 { guard FileManager.default.createFile(atPath: save.path, contents: nil) else { throw CocoaError(.fileWriteUnknown) } }
            output = try FileHandle(forWritingTo: save)
            try output!.truncate(atOffset: at) // also moves there
            if let v = reply.headers["x-ver"] { Part.mark(save, v) }
        }
        defer { try? output?.close() }
        let expected = reply.headers["content-length"].flatMap { Int64($0) }
        if output != nil { progress?.totalUnitCount = max(Int64(at) + (expected ?? 1), 1); progress?.completedUnitCount = Int64(at) }
        var got: Int64 = 0
        func take(_ d: Data) throws {
            got += Int64(d.count)
            if let output { try output.write(contentsOf: d); progress?.completedUnitCount = Int64(at) + got } else { reply.body.append(d) }
        }
        try take(Data(head[split.upperBound...]))
        while true {
            let n = read(s, &buf, buf.count)
            if n < 0 { throw SocketError.broken }
            if n == 0 { break }
            try take(Data(buf[0..<n]))
        }
        if let expected, got != expected { throw SocketError.broken }
        return reply
    }

    private func write(_ s: Int32, _ d: Data) throws {
        try d.withUnsafeBytes { (p: UnsafeRawBufferPointer) in
            var at = 0
            while at < p.count {
                let n = Darwin.write(s, p.baseAddress! + at, p.count - at)
                if n <= 0 { throw SocketError.broken }
                at += n
            }
        }
    }
}

/// A file that is being received. What arrived before a break stays on disk,
/// so that the download goes on there.
enum Part {
    private static let key = "net.meta-thinking.cdx.ver"
    static func mark(_ u: URL, _ ver: String) { _ = ver.withCString { setxattr(u.path, key, $0, strlen($0), 0, 0) } }
    static func unmark(_ u: URL) { removexattr(u.path, key, 0) }
    /// What to ask for, to get only the rest.
    static func query(_ u: URL) -> [String: String] {
        var b = [UInt8](repeating: 0, count: 1024)
        let n = getxattr(u.path, key, &b, b.count, 0, 0)
        guard n > 0, let size = try? FileManager.default.attributesOfItem(atPath: u.path)[.size] as? Int64, size > 0 else { return [:] }
        return ["from": String(size), "ver": String(decoding: b[0..<n], as: UTF8.self)]
    }
    /// Whether a complete file has the checksum its cloud gave. sum: "md5 …" or "quickxor …".
    /// Returns the file's own one if they differ.
    static func differs(_ u: URL, from sum: String) throws -> String? {
        let w = sum.split(separator: " ").map(String.init)
        guard w.count == 2, w[0] == "md5" || w[0] == "quickxor" else { return nil }
        let f = try FileHandle(forReadingFrom: u)
        defer { try? f.close() }
        var md5 = Insecure.MD5(), quick = QuickXor()
        while try autoreleasepool(invoking: {
            guard let b = try f.read(upToCount: 1 << 20), !b.isEmpty else { return false }
            if w[0] == "md5" { md5.update(data: b) } else { quick.update(b) }
            return true
        }) {}
        let own = w[0] == "md5" ? md5.finalize().map { $0 } : quick.finish()
        let hex = own.map { String(format: "%02x", $0) }.joined()
        return hex == w[1].lowercased() ? nil : hex
    }
    /// Parts nobody came back for would fill the disk.
    static func clean(_ dir: URL) {
        let old = Date().addingTimeInterval(-14 * 86400) // a paused download keeps its part
        for u in (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.contentModificationDateKey])) ?? []
        where u.pathExtension == "part" {
            if let d = try? u.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate, d < old { try? FileManager.default.removeItem(at: u) }
        }
    }
}

/// Microsoft's checksum: every byte is XORed in at one of 160 bit positions.
struct QuickXor {
    private var cells = [UInt8](repeating: 0, count: 160), n = 0

    mutating func update(_ d: Data) {
        d.withUnsafeBytes { (b: UnsafeRawBufferPointer) in
            cells.withUnsafeMutableBufferPointer { c in
                var at = n % 160
                for x in b { c[at] ^= x; at += 1; if at == 160 { at = 0 } }
            }
        }
        n += d.count
    }

    func finish() -> [UInt8] {
        var h = [UInt8](repeating: 0, count: 21)
        for (i, c) in cells.enumerated() {
            let bit = i * 11 % 160, v = UInt16(c) << (bit % 8)
            h[bit / 8] ^= UInt8(truncatingIfNeeded: v)
            h[bit / 8 + 1] ^= UInt8(v >> 8)
        }
        h[0] ^= h[20]
        for i in 0..<8 { h[12 + i] ^= UInt8(truncatingIfNeeded: n >> (8 * i)) }
        return Array(h[..<20])
    }
}
