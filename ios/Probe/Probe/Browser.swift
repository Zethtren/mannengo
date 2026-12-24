import SwiftUI
import WebKit

/// What `probe.js` says about the video in one frame.
struct Report {
    let playing: Bool
    let time: Double
    let width: Int
    let height: Int
    /// The page set up copy protection for this video.
    let protected: Bool
    let error: String?
    let host: String

    init?(_ body: Any, host: String) {
        guard let d = body as? [String: Any], let time = d["time"] as? Double else { return nil }
        self.time = time
        self.host = host
        playing = d["playing"] as? Bool ?? false
        width = d["width"] as? Int ?? 0
        height = d["height"] as? Int ?? 0
        protected = d["protected"] as? Bool ?? false
        error = d["error"] as? String
    }
}

@Observable
final class Browser: NSObject, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    var address = ""
    /// Phone pages of streaming sites send you to their own app, so ask for the desktop page by default.
    var desktop = (UserDefaults.standard.object(forKey: "ProbeDesktop") as? NSString)?.boolValue ?? true {
        didSet { webView.reload() }
    }
    private(set) var filling = false
    /// Fill's buttons: shown for a few seconds after a tap on the video.
    private(set) var showingControls = false
    @ObservationIgnored private var hideControls: Task<Void, Never>?
    private(set) var report: Report?
    /// Playback steps noted by `diagnose.js` since the page opened, oldest first, with repeats counted.
    private(set) var notes: [(text: String, count: Int)] = []
    private var loadError: String?
    /// What `captions.js` found on a YouTube video.
    private var subtitles: String?
    var showingSettings = false
    private var mannengoState = "loading"
    @ObservationIgnored let mannengo = Mannengo()
    @ObservationIgnored private var autoFilled = false

    /// The frame that holds the video; on some sites the player is an iframe from another domain.
    @ObservationIgnored private var videoFrame: WKFrameInfo?
    @ObservationIgnored private(set) var webView: WKWebView!
    /// Our script runs apart from the page's own scripts, as the browser extension's does.
    private static let world = WKContentWorld.world(name: "mannengo-probe")

    override init() {
        super.init()
        ScriptedFocusKeyboard.enable()
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        // Same ending as Safari's own; without it sites see an unknown browser.
        config.applicationNameForUserAgent = "Version/\(UIDevice.current.systemVersion) Safari/605.1.15"
        for (file, world) in [("probe", Self.world), ("desktop", .page), ("diagnose", .page), ("fullscreen", .page), ("captions", .page)] {
            let source = try! String(contentsOf: Bundle.main.url(forResource: file, withExtension: "js")!, encoding: .utf8)
            config.userContentController.addUserScript(WKUserScript(
                source: source, injectionTime: .atDocumentStart, forMainFrameOnly: false, in: world))
        }
        config.userContentController.add(self, contentWorld: Self.world, name: "probe")
        config.userContentController.add(self, contentWorld: .page, name: "diagnose")
        config.userContentController.add(self, contentWorld: .page, name: "fill")
        config.userContentController.add(self, contentWorld: .page, name: "captions")
        config.webExtensionController = mannengo.controller

        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        webView.isInspectable = true
        mannengo.webView = webView
        mannengo.onOpenSettings = { [weak self] in self?.showingSettings = true }
        // `-ProbeURL <address>` as a launch argument opens another page (used for simulator checks).
        let first = UserDefaults.standard.string(forKey: "ProbeURL") ?? "https://www.youtube.com"
        Task {
            mannengoState = await mannengo.load().map { "failed: \($0)" } ?? "loaded"
            open(first)
            #if DEBUG
            // `-ProbeJS <script>` runs in the page 20 seconds later (used for simulator checks).
            if let script = UserDefaults.standard.string(forKey: "ProbeJS") {
                try? await Task.sleep(for: .seconds(20))
                webView.evaluateJavaScript(script, in: nil, in: .page)
            }
            #endif
        }
    }

    var status: String {
        if let loadError { return "Can't play: \(loadError)" }
        guard let r = report else { return "No video found yet" }
        if let error = r.error { return "Video error: \(error)" }
        let size = r.width > 0 ? "\(r.width)×\(r.height)" : "no picture"
        return "\(r.playing ? "Playing" : "Paused") \(Int(r.time))s · \(size) · protected: \(r.protected ? "yes" : "no") · \(r.host)" + (subtitles.map { " · \($0)" } ?? "")
    }

    /// Everything the Details screen shows, as text to copy.
    var details: String {
        let phone = "iOS \(UIDevice.current.systemVersion) · desktop \(desktop ? "on" : "off")"
        return ([phone, "Mannengo \(mannengoState)", status] + mannengo.errors.map { "Mannengo error: \($0)" } + notes.map { $0.count > 1 ? "\($0.text) (×\($0.count))" : $0.text }).joined(separator: "\n")
    }

    func open(_ text: String) {
        let text = text.trimmingCharacters(in: .whitespaces)
        guard let url = URL(string: text.contains("://") ? text : "https://\(text)") else { return }
        webView.load(URLRequest(url: url))
    }

    func setFill(_ on: Bool) {
        guard on != filling else { return }
        filling = on
        showControls()
        // The camera cutout's height. It is at the top upright and at the sides when turned, always equally deep.
        let insets = webView.window?.safeAreaInsets ?? .zero
        run("mannengoProbe.fill(\(on), \(max(insets.top, insets.left, insets.right)))")
        if !on { turn(to: .portrait) }
    }

    /// For when the phone's rotation lock is on: turns the picture without turning the phone.
    func rotate() { turn(to: scene?.effectiveGeometry.interfaceOrientation.isPortrait == true ? .landscape : .portrait) }

    /// iOS keeps what `rotate()` asked for, even after a restart, so follow the phone ourselves when it is turned.
    /// With the rotation lock on, iOS doesn't report turns, and `rotate()` stays in charge.
    func followPhone(starting: Bool = false) {
        let phone = UIDevice.current.orientation
        if phone.isLandscape { turn(to: .landscape) } else if phone == .portrait || starting { turn(to: .portrait) }
    }

    private var scene: UIWindowScene? { UIApplication.shared.connectedScenes.first as? UIWindowScene }
    private func turn(to orientations: UIInterfaceOrientationMask) {
        scene?.requestGeometryUpdate(.iOS(interfaceOrientations: orientations))
    }

    func showControls() {
        showingControls = true
        hideControls?.cancel()
        hideControls = Task {
            try? await Task.sleep(for: .seconds(3))
            if !Task.isCancelled { showingControls = false }
        }
    }

    func togglePlay() { run("mannengoProbe.togglePlay()") }

    private func run(_ js: String) {
        webView.evaluateJavaScript(js, in: videoFrame, in: Self.world)
    }

    // MARK: Messages from probe.js

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.body as? String == "tap" { showingControls ? (showingControls = false) : showControls(); return }
        if message.name == "fill" { setFill(true); return }
        if message.name == "captions" { subtitles = message.body as? String; return }
        if message.name == "diagnose" {
            guard let text = message.body as? String else { return }
            // "HDCP" as a number: the copy protection found a screen it doesn't trust.
            if text.contains("1212433232") { loadError = "this video can't play while the screen is mirrored, recorded or on AirPlay. Stop that and reload." }
            if let i = notes.firstIndex(where: { $0.text == text }) { notes[i].count += 1 }
            else if notes.count < 80 { notes.append((text, 1)) }
            #if DEBUG
            // Can be fetched from a connected phone: `xcrun devicectl device copy from --domain-type appDataContainer`.
            try? "\(webView.url?.host() ?? "")\n\(details)".write(to: .documentsDirectory.appending(path: "details.txt"), atomically: true, encoding: .utf8)
            #endif
            return
        }
        guard let r = Report(message.body, host: message.frameInfo.securityOrigin.host) else { return }
        // Pages can hold several videos (previews, ads): a playing one wins over a paused one elsewhere.
        if let current = report, current.playing, !r.playing, current.host != r.host { return }
        report = r
        videoFrame = message.frameInfo
        #if DEBUG
        // `-ProbeFill <seconds>` fills the screen for that long, then exits (used for simulator checks).
        let seconds = UserDefaults.standard.double(forKey: "ProbeFill")
        if seconds > 0, !autoFilled {
            autoFilled = true
            setFill(true)
            DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { self.setFill(false) }
        }
        #endif
    }

    // MARK: Navigation

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, preferences: WKWebpagePreferences,
                 decisionHandler: @escaping (WKNavigationActionPolicy, WKWebpagePreferences) -> Void) {
        preferences.preferredContentMode = desktop ? .desktop : .mobile
        decisionHandler(.allow, preferences)
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) { notes = [] }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        address = webView.url?.absoluteString ?? ""
        loadError = nil
        report = nil
        subtitles = nil
        videoFrame = nil
        setFill(false)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        // -999 is "cancelled": another load replaced this one.
        if (error as NSError).code != NSURLErrorCancelled { loadError = error.localizedDescription }
    }

    /// Links that ask for a new window open here instead.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        webView.load(action.request)
        return nil
    }
}

struct SettingsView: UIViewRepresentable {
    let mannengo: Mannengo
    func makeUIView(context: Context) -> UIView { mannengo.settingsView() ?? UIView() }
    func updateUIView(_ view: UIView, context: Context) {}
}

struct WebView: UIViewRepresentable {
    let browser: Browser
    func makeUIView(context: Context) -> WKWebView { browser.webView }
    func updateUIView(_ view: WKWebView, context: Context) {
        view.scrollView.contentInsetAdjustmentBehavior = browser.filling ? .never : .automatic
        // Nothing may move the video while it fills the screen.
        view.scrollView.isScrollEnabled = !browser.filling
        view.scrollView.pinchGestureRecognizer?.isEnabled = !browser.filling
        view.allowsBackForwardNavigationGestures = !browser.filling
        view.allowsLinkPreview = !browser.filling
        for case let drag as UIDragInteraction in view.scrollView.subviews.flatMap(\.interactions) { drag.isEnabled = !browser.filling }
    }
}
