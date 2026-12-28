// Draws finder/OnDevice.icns, the mark for files on this Mac: swift scripts/badge.swift
import AppKit
let set = FileManager.default.temporaryDirectory.appendingPathComponent("OnDevice.iconset")
try? FileManager.default.createDirectory(at: set, withIntermediateDirectories: true)
for (pt, scale) in [(16, 1), (16, 2), (32, 1), (32, 2), (128, 1), (128, 2), (256, 1), (256, 2)] {
    let px = pt * scale, s = CGFloat(px)
    let r = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4,
                             hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: r)
    NSColor(srgbRed: 0.2, green: 0.78, blue: 0.35, alpha: 1).setFill()
    NSBezierPath(ovalIn: NSRect(x: 0, y: 0, width: s, height: s)).fill()
    let p = NSBezierPath()
    p.move(to: NSPoint(x: s * 0.28, y: s * 0.49)); p.line(to: NSPoint(x: s * 0.44, y: s * 0.32)); p.line(to: NSPoint(x: s * 0.73, y: s * 0.67))
    p.lineWidth = s * 0.115; p.lineCapStyle = .round; p.lineJoinStyle = .round
    NSColor.white.setStroke(); p.stroke()
    NSGraphicsContext.current?.flushGraphics()
    try r.representation(using: .png, properties: [:])!.write(to: set.appendingPathComponent("icon_\(pt)x\(pt)\(scale == 2 ? "@2x" : "").png"))
}
let p = Process(); p.executableURL = URL(fileURLWithPath: "/usr/bin/iconutil")
p.arguments = ["-c", "icns", set.path, "-o", "finder/OnDevice.icns"]
try p.run(); p.waitUntilExit()
