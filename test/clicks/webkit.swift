// Opens a page in the engine that draws the app's window on a Mac, out of sight.
// swift test/clicks/webkit.swift <address>   (ends when it is killed)
import WebKit
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let view = WKWebView(frame: NSRect(x: 0, y: 0, width: 1100, height: 1000))
// The page counts as visible although nobody sees it.
let off = NSSelectorFromString("_setWindowOcclusionDetectionEnabled:")
if view.responds(to: off) {
  typealias Set = @convention(c) (AnyObject, Selector, Bool) -> Void
  unsafeBitCast(view.method(for: off), to: Set.self)(view, off, false)
}
let window = NSWindow(contentRect: NSRect(x: -5000, y: -5000, width: 1100, height: 1000), styleMask: [.borderless], backing: .buffered, defer: false)
window.contentView = view
window.orderBack(nil)
view.load(URLRequest(url: URL(string: CommandLine.arguments[1])!))
app.run()
