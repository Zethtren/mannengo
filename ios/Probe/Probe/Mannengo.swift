import UIKit
import WebKit

/// Loads the real Mannengo extension (the files the Mac app ships) into this app's browser.
/// iOS treats the app as a browser with one window holding one tab.
final class Mannengo: NSObject, WKWebExtensionControllerDelegate, WKWebExtensionWindow, WKWebExtensionTab {
    // A fixed identifier, so the extension's settings are still there the next time the app opens.
    let controller = WKWebExtensionController(configuration: .init(identifier: UUID(uuidString: "6D616E6E-656E-476F-8000-000000000001")!))
    private(set) var context: WKWebExtensionContext?
    weak var webView: WKWebView?
    var onOpenSettings: () -> Void = {}
    let anki = AnkiMobile()

    /// Returns what went wrong, or nil.
    func load() async -> String? {
        do {
            guard let files = Bundle.main.url(forResource: "Extension", withExtension: nil) else { return "files missing from the app" }
            let context = WKWebExtensionContext(for: try await WKWebExtension(resourceBaseURL: files))
            context.uniqueIdentifier = "com.zeth.mannengo.probe.extension"
            context.isInspectable = true
            for permission in context.webExtension.requestedPermissions {
                context.setPermissionStatus(.grantedExplicitly, for: permission)
            }
            for pattern in context.webExtension.allRequestedMatchPatterns {
                context.setPermissionStatus(.grantedExplicitly, for: pattern)
            }
            controller.delegate = self
            try controller.load(context)
            controller.didOpenWindow(self)
            controller.didOpenTab(self)
            controller.didFocusWindow(self)
            controller.didActivateTab(self, previousActiveTab: nil)
            self.context = context
            // Wait for its background part, so the first page can already talk to it.
            try await context.loadBackgroundContent()
            return nil
        } catch {
            return error.localizedDescription
        }
    }

    var errors: [String] { context?.errors.map(\.localizedDescription) ?? [] }

    /// A web view showing the extension's own settings page.
    func settingsView() -> WKWebView? {
        guard let context, let url = context.optionsPageURL, let configuration = context.webViewConfiguration else { return nil }
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.load(URLRequest(url: url))
        return view
    }

    // MARK: The browser, as the extension sees it

    func webExtensionController(_ controller: WKWebExtensionController, openWindowsFor context: WKWebExtensionContext) -> [any WKWebExtensionWindow] { [self] }
    func webExtensionController(_ controller: WKWebExtensionController, focusedWindowFor context: WKWebExtensionContext) -> (any WKWebExtensionWindow)? { self }
    func webExtensionController(_ controller: WKWebExtensionController, openOptionsPageFor context: WKWebExtensionContext, completionHandler: @escaping ((any Error)?) -> Void) {
        onOpenSettings()
        completionHandler(nil)
    }

    /// The extension's Anki messages (see `anki()` in src/anki/client.ts).
    func webExtensionController(_ controller: WKWebExtensionController, sendMessage message: Any, toApplicationWithIdentifier identifier: String?,
                                for context: WKWebExtensionContext, replyHandler: @escaping (Any?, (any Error)?) -> Void) {
        Task { replyHandler(await anki.reply(to: message), nil) }
    }

    func tabs(for context: WKWebExtensionContext) -> [any WKWebExtensionTab] { [self] }
    func activeTab(for context: WKWebExtensionContext) -> (any WKWebExtensionTab)? { self }

    func window(for context: WKWebExtensionContext) -> (any WKWebExtensionWindow)? { self }
    func webView(for context: WKWebExtensionContext) -> WKWebView? { webView }
}
