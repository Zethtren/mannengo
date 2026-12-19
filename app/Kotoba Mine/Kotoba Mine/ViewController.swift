//
//  ViewController.swift
//  Kotoba Mine
//
//  Created by Houston Bova on 12/19/26.
//

import Cocoa
import SafariServices
import WebKit

// Catppuccin Mocha
extension NSColor {
    static let mochaBase = NSColor(srgbRed: 0x1e/255, green: 0x1e/255, blue: 0x2e/255, alpha: 1)     // #1e1e2e
    static let mochaText = NSColor(srgbRed: 0xcd/255, green: 0xd6/255, blue: 0xf4/255, alpha: 1)     // #cdd6f4
    static let mochaSubtext0 = NSColor(srgbRed: 0xa6/255, green: 0xad/255, blue: 0xc8/255, alpha: 1) // #a6adc8
    static let mochaMauve = NSColor(srgbRed: 0xcb/255, green: 0xa6/255, blue: 0xf7/255, alpha: 1)    // #cba6f7
    static let mochaSurface0 = NSColor(srgbRed: 0x31/255, green: 0x32/255, blue: 0x44/255, alpha: 1) // #313244
}

let extensionBundleIdentifier = "com.zeth.kotobamine.Extension"

class ViewController: NSViewController, WKNavigationDelegate, WKScriptMessageHandler {

    @IBOutlet var webView: WKWebView!

    override func viewDidLoad() {
        super.viewDidLoad()

        self.webView.navigationDelegate = self
        self.view.wantsLayer = true
        self.view.layer?.backgroundColor = NSColor.mochaBase.cgColor
        self.webView.underPageBackgroundColor = .mochaBase

        self.webView.configuration.userContentController.add(self, name: "controller")

        self.webView.loadFileURL(Bundle.main.url(forResource: "Main", withExtension: "html")!, allowingReadAccessTo: Bundle.main.resourceURL!)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        SFSafariExtensionManager.getStateOfSafariExtension(withIdentifier: extensionBundleIdentifier) { (state, error) in
            guard let state = state, error == nil else {
                // Insert code to inform the user that something went wrong.
                return
            }

            DispatchQueue.main.async {
                if #available(macOS 13, *) {
                    webView.evaluateJavaScript("show(\(state.isEnabled), true)")
                } else {
                    webView.evaluateJavaScript("show(\(state.isEnabled), false)")
                }
            }
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        if (message.body as! String != "open-preferences") {
            return;
        }

        SFSafariApplication.showPreferencesForExtension(withIdentifier: extensionBundleIdentifier) { error in
            DispatchQueue.main.async {
                NSApplication.shared.terminate(nil)
            }
        }
    }

}
