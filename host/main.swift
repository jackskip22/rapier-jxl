// A WKWebView app on a Mac, as Tauri and native shells make one: it opens a page at a chosen device pixel ratio, waits
// for window.result, and writes it to a file.
//   wkhost <url> <out.json> <device pixel ratio>
import Cocoa
import WebKit

let arguments = CommandLine.arguments
guard arguments.count == 4, let address = URL(string: arguments[1]), let ratio = Double(arguments[3]) else {
  FileHandle.standardError.write("wkhost <url> <out.json> <device pixel ratio>\n".data(using: .utf8)!)
  exit(64)
}
let output = arguments[2]

func finish(_ text: String, _ code: Int32) -> Never {
  try? text.write(toFile: output, atomically: true, encoding: .utf8)
  exit(code)
}

final class Host: NSObject, NSApplicationDelegate {
  let address: URL, ratio: Double
  var window: NSWindow!
  var web: WKWebView!

  init(address: URL, ratio: Double) { self.address = address; self.ratio = ratio; super.init() }

  func applicationDidFinishLaunching(_ notification: Notification) {
    web = WKWebView(frame: NSRect(x: 0, y: 0, width: 900, height: 700), configuration: WKWebViewConfiguration())
    // The runner's screen draws at 1. WebKit's own setting for the view's scale gives the page the ratio asked for.
    let scale = NSSelectorFromString("_setOverrideDeviceScaleFactor:")
    guard web.responds(to: scale) else { finish("{\"error\":\"this WebKit cannot set the device scale\"}", 3) }
    typealias SetScale = @convention(c) (AnyObject, Selector, CGFloat) -> Void
    unsafeBitCast(web.method(for: scale), to: SetScale.self)(web, scale, CGFloat(ratio))
    window = NSWindow(contentRect: web.frame, styleMask: [.titled], backing: .buffered, defer: false)
    window.contentView = web
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    web.load(URLRequest(url: address))
    poll()
  }

  func poll() {
    web.evaluateJavaScript("window.result ? JSON.stringify(window.result) : null") { value, _ in
      if let text = value as? String { finish(text, 0) }
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.poll() }
    }
  }
}

let app = NSApplication.shared
let host = Host(address: address, ratio: ratio)
app.delegate = host
app.setActivationPolicy(.regular)
DispatchQueue.main.asyncAfter(deadline: .now() + 240) { finish("{\"error\":\"no result in 240 seconds\"}", 2) }
app.run()
