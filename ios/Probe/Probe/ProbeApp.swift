// Throwaway test app. It answers three questions on a real iPhone:
//   1. Do streaming sites play their (copy-protected) video inside our own app?
//   2. Does the real Mannengo extension run in it: subtitles over the video, tap a word to look it up?
//   3. Can we fill the screen with the video without the system's full screen player?
import AVFoundation
import SwiftUI

@main
struct ProbeApp: App {
    init() {
        // Play sound even when the phone's silent switch is on, as video apps do.
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
    }

    var body: some Scene {
        WindowGroup { ContentView() }
    }
}

struct ContentView: View {
    @State private var browser = Browser()
    @State private var showingDetails = false
    @Environment(\.scenePhase) private var phase
    @Environment(\.verticalSizeClass) private var height
    private var upright: Bool { height == .regular }
    private var anki: AnkiMobile { browser.mannengo.anki }

    var body: some View {
        VStack(spacing: 0) {
            if !browser.filling { toolbar }
            WebView(browser: browser)
                .ignoresSafeArea(edges: browser.filling ? .vertical : .bottom)
                .overlay(alignment: .top) { if browser.filling && !upright && browser.showingControls { fillControls } }
                .overlay(alignment: .bottom) { if browser.filling && upright { uprightControls } }
        }
        .background { (browser.filling ? Color.black : Color(.systemBackground)).ignoresSafeArea() }
        .statusBarHidden(browser.filling)
        .persistentSystemOverlays(browser.filling ? .hidden : .automatic)
        .onAppear { UIDevice.current.beginGeneratingDeviceOrientationNotifications(); browser.followPhone(starting: true) }
        .onReceive(NotificationCenter.default.publisher(for: UIDevice.orientationDidChangeNotification)) { _ in browser.followPhone() }
        .onOpenURL { anki.returned(with: $0) }
        .onChange(of: phase) { if phase == .active { anki.becameActive() } }
        .alert("Anki", isPresented: .init(get: { anki.message != nil }, set: { if !$0 { anki.message = nil } })) {} message: { Text(anki.message ?? "") }
        .sheet(isPresented: $browser.showingSettings) { SettingsView(mannengo: browser.mannengo) }
        .sheet(isPresented: $showingDetails) {
            NavigationStack {
                ScrollView {
                    Text(browser.details)
                        .font(.footnote.monospaced())
                        .textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding()
                }
                .navigationTitle("Playback details")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { Button("Copy") { UIPasteboard.general.string = browser.details } }
            }
        }
    }

    private var toolbar: some View {
        VStack(spacing: 6) {
            HStack {
                Button("Back", systemImage: "chevron.left") { browser.webView.goBack() }
                    .labelStyle(.iconOnly)
                TextField("Address", text: $browser.address)
                    .textFieldStyle(.roundedBorder)
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .onSubmit { browser.open(browser.address) }
                Button("Reload", systemImage: "arrow.clockwise") { browser.webView.reload() }
                    .labelStyle(.iconOnly)
            }
            HStack {
                Button("Crunchyroll") { browser.open("https://www.crunchyroll.com") }
                Button("YouTube") { browser.open("https://www.youtube.com") }
                Spacer()
                Toggle("Desktop", isOn: $browser.desktop).toggleStyle(.button)
                Button("Fill") { browser.setFill(true) }
                    .buttonStyle(.borderedProminent)
                    .disabled(browser.report == nil)
            }
            HStack {
                Text(browser.status)
                    .font(.caption.monospaced())
                    .frame(maxWidth: .infinity, alignment: .leading)
                if !anki.queue.isEmpty { Button("Send \(anki.queue.count) to Anki") { anki.sendQueue() }.font(.caption).buttonStyle(.borderedProminent) }
                Button("Settings") { browser.showingSettings = true }.font(.caption)
                Button("Details") { showingDetails = true }.font(.caption)
            }
        }
        .padding(8)
    }

    private var fillControls: some View {
        HStack(spacing: 12) {
            control("Exit", "xmark") { browser.setFill(false) }
            control("Play/Pause", "playpause.fill") { browser.togglePlay(); browser.showControls() }.labelStyle(.iconOnly)
            control("Rotate", "rotate.right") { browser.rotate(); browser.showControls() }.labelStyle(.iconOnly)
            if !anki.queue.isEmpty { control("Send \(anki.queue.count) to Anki", "rectangle.stack.badge.plus") { anki.sendQueue() } }
            Spacer()
        }
        .padding(12)
    }

    /// Always there below the video, on the panel the extension draws. probe.js keeps this height free.
    private var uprightControls: some View {
        HStack {
            barButton("Exit", "xmark") { browser.setFill(false) }
            Spacer()
            barButton("Play/Pause", "playpause.fill") { browser.togglePlay() }
            Spacer()
            barButton("Rotate", "rotate.right") { browser.rotate() }
            Spacer()
            Button("Send \(anki.queue.count) to Anki", systemImage: "rectangle.stack.badge.plus") { anki.sendQueue() }
                .labelStyle(.titleAndIcon)
                .font(.subheadline.weight(.semibold))
                .disabled(anki.queue.isEmpty)
        }
        .foregroundStyle(.white)
        .padding(.horizontal, 12)
        .frame(height: 60)
    }

    /// An icon whose whole square can be tapped, not just its lines.
    private func barButton(_ title: String, _ symbol: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Label(title, systemImage: symbol)
                .labelStyle(.iconOnly)
                .font(.title3)
                .frame(width: 56, height: 56)
                .contentShape(.rect)
        }
        .buttonStyle(.plain)
    }

    /// Dark behind white, so it reads over any picture.
    private func control(_ title: String, _ symbol: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Label(title, systemImage: symbol)
                .font(.headline)
                .foregroundStyle(.white)
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
                .background(.black.opacity(0.75), in: .capsule)
        }
        .buttonStyle(.plain)
    }
}
