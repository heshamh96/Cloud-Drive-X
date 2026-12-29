// Draws the marks for what is on this Mac, OnDevice.icns, and for folders that are
// partly, PartlyOnDevice.icns: swift scripts/badge.swift
import AppKit
for (name, all) in [("OnDevice", true), ("PartlyOnDevice", false)] {
let set = FileManager.default.temporaryDirectory.appendingPathComponent("\(name).iconset")
try? FileManager.default.createDirectory(at: set, withIntermediateDirectories: true)
for (pt, scale) in [(16, 1), (16, 2), (32, 1), (32, 2), (128, 1), (128, 2), (256, 1), (256, 2)] {
    let px = pt * scale, s = CGFloat(px)
    let r = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4,
                             hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: r)
    let green = NSColor(srgbRed: 0.2, green: 0.78, blue: 0.35, alpha: 1)
    green.setFill()
    NSBezierPath(ovalIn: NSRect(x: 0, y: 0, width: s, height: s)).fill()
    if !all { NSColor.white.setFill(); NSBezierPath(ovalIn: NSRect(x: s * 0.12, y: s * 0.12, width: s * 0.76, height: s * 0.76)).fill() }
    let p = NSBezierPath()
    p.move(to: NSPoint(x: s * 0.28, y: s * 0.49)); p.line(to: NSPoint(x: s * 0.44, y: s * 0.32)); p.line(to: NSPoint(x: s * 0.73, y: s * 0.67))
    p.lineWidth = s * 0.115; p.lineCapStyle = .round; p.lineJoinStyle = .round
    (all ? NSColor.white : green).setStroke(); p.stroke()
    NSGraphicsContext.current?.flushGraphics()
    try r.representation(using: .png, properties: [:])!.write(to: set.appendingPathComponent("icon_\(pt)x\(pt)\(scale == 2 ? "@2x" : "").png"))
}
let p = Process(); p.executableURL = URL(fileURLWithPath: "/usr/bin/iconutil")
p.arguments = ["-c", "icns", set.path, "-o", "finder/\(name).icns"]
try p.run(); p.waitUntilExit()
}
