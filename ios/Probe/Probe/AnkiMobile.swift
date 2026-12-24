import Foundation
import Network
import UIKit

/// Answers the messages the extension normally sends to AnkiConnect, and passes cards on to AnkiMobile.
///
/// AnkiMobile only accepts whole new cards, through `anki://` links that switch to it. The extension adds
/// a card at once and completes it a little later (audio, next lines). So cards wait in a queue on disk,
/// where they can still change, until the user sends them. One is removed only when AnkiMobile reports it added.
@Observable
final class AnkiMobile {
    struct Note: Codable {
        struct Media: Codable { var field: String; var filename: String; var data: Data?; var url: String? }
        let id: Int
        var deck: String
        var type: String
        var fields: [String: String]
        var tags: [String]
        var media: [Media]
    }

    private(set) var queue: [Note] = []
    /// The last thing worth telling the user.
    var message: String?
    private(set) var decks = UserDefaults.standard.stringArray(forKey: "ankiDecks") ?? []
    private var noteTypes = UserDefaults.standard.stringArray(forKey: "ankiNoteTypes") ?? []

    private enum Waiting: Equatable { case decks, readingDecks, added(Int) }
    @ObservationIgnored private var waiting: Waiting?
    @ObservationIgnored private var decksDone: CheckedContinuation<String?, Never>?
    @ObservationIgnored private var sent = 0
    @ObservationIgnored private let server = MediaServer()
    @ObservationIgnored private var background = UIBackgroundTaskIdentifier.invalid
    private static let file = URL.applicationSupportDirectory.appending(path: "anki-queue.json")

    init() {
        if let data = try? Data(contentsOf: Self.file) { queue = (try? JSONDecoder().decode([Note].self, from: data)) ?? [] }
    }

    private func save() {
        do {
            try FileManager.default.createDirectory(at: .applicationSupportDirectory, withIntermediateDirectories: true)
            try JSONEncoder().encode(queue).write(to: Self.file, options: .atomic)
        } catch { message = "Could not save the waiting cards: \(error.localizedDescription)" }
    }

    // MARK: The extension's side

    /// AnkiConnect's reply format: `result`, or `error`.
    func reply(to message: Any) async -> [String: Any] {
        guard let m = message as? [String: Any], let action = m["action"] as? String else { return failure("Unknown message") }
        let params = m["params"] as? [String: Any] ?? [:]
        switch action {
        case "version": return success(6)
        case "deckNames":
            return decks.isEmpty ? failure("No decks yet. Get them in Settings.") : success(decks)
        case "modelNames": return success(noteTypes)
        case "createModel":
            return failure("AnkiMobile doesn't have the Mannengo card type yet. Add it in Settings.")
        case "getDecks": return await fetchDecks().map(failure) ?? success(NSNull())
        case "installCardType": return await installCardType()
        case "sendCards": sendQueue(); return success(NSNull())
        case "findNotes": return success([Int]()) // AnkiMobile has no way to ask
        case "addNote": return add(params["note"] as? [String: Any] ?? [:])
        case "updateNoteFields": return update(params["note"] as? [String: Any] ?? [:])
        default: return failure("Not possible with AnkiMobile: \(action)")
        }
    }

    private func success(_ result: Any) -> [String: Any] { ["result": result, "error": NSNull()] }
    private func failure(_ text: String) -> [String: Any] { ["result": NSNull(), "error": text] }

    private func add(_ note: [String: Any]) -> [String: Any] {
        guard let deck = note["deckName"] as? String, let type = note["modelName"] as? String,
              let fields = note["fields"] as? [String: String] else { return failure("Incomplete card") }
        let id = max(Int(Date().timeIntervalSince1970 * 1000), (queue.last?.id ?? 0) + 1)
        queue.append(Note(id: id, deck: deck, type: type, fields: fields, tags: note["tags"] as? [String] ?? [], media: media(in: note)))
        save()
        return success(id)
    }

    private func update(_ note: [String: Any]) -> [String: Any] {
        guard let id = note["id"] as? Int, let i = queue.firstIndex(where: { $0.id == id }) else {
            return failure("The card was already sent to AnkiMobile")
        }
        queue[i].fields.merge(note["fields"] as? [String: String] ?? [:]) { $1 }
        for m in media(in: note) {
            queue[i].media.removeAll { $0.field == m.field }
            queue[i].media.append(m)
        }
        save()
        return success(NSNull())
    }

    private func media(in note: [String: Any]) -> [Note.Media] {
        ["picture", "audio"].flatMap { note[$0] as? [[String: Any]] ?? [] }.compactMap { m in
            guard let filename = m["filename"] as? String, let field = (m["fields"] as? [String])?.first else { return nil }
            return .init(field: field, filename: filename, data: (m["data"] as? String).flatMap { Data(base64Encoded: $0) }, url: m["url"] as? String)
        }
    }

    // MARK: AnkiMobile's side

    /// Asks AnkiMobile for its decks and note types. Returns once the user is back: what went wrong, or nil.
    private func fetchDecks() async -> String? {
        guard waiting == nil else { return "Still waiting for AnkiMobile." }
        return await withCheckedContinuation {
            decksDone = $0
            openAnki("infoForAdding", [("x-success", "mannengo-probe://decks")], waiting: .decks)
        }
    }

    private func finishDecks(_ problem: String?) {
        waiting = nil
        decksDone?.resume(returning: problem)
        decksDone = nil
    }

    /// AnkiMobile can't be asked to create a note type, but it imports packages. Mannengo.apkg holds ours, with
    /// one example card (made by scripts/make-apkg.mjs). Offers it through the share sheet. The result is whether the
    /// user went to another app with it, and comes once they are back.
    private func installCardType() async -> [String: Any] {
        guard let package = Bundle.main.url(forResource: "Mannengo", withExtension: "apkg"),
              var top = (UIApplication.shared.connectedScenes.first as? UIWindowScene)?.keyWindow?.rootViewController else { return failure("The card type is missing from the app.") }
        while let next = top.presentedViewController { top = next }
        let sheet = UIActivityViewController(activityItems: [package], applicationActivities: nil)
        let (chosen, problem) = await withCheckedContinuation { done in
            sheet.completionWithItemsHandler = { _, completed, _, error in
                // Called for each choice made in the sheet, so only the first may answer.
                sheet.completionWithItemsHandler = nil
                done.resume(returning: (completed, error?.localizedDescription))
            }
            top.present(sheet, animated: true)
        }
        if let problem { return failure(problem) }
        guard chosen else { return success(false) }
        // Choices like Save to Files stay in this app; AnkiMobile comes to the front within moments.
        for _ in 0..<30 where UIApplication.shared.applicationState != .background { try? await Task.sleep(for: .milliseconds(100)) }
        guard UIApplication.shared.applicationState == .background else { return success(false) }
        while UIApplication.shared.applicationState != .active { try? await Task.sleep(for: .milliseconds(100)) }
        return success(true)
    }

    func sendQueue() {
        guard waiting == nil, !queue.isEmpty else { return }
        sent = 0
        // AnkiMobile downloads the pictures and sound from us while we are in the background.
        background = UIApplication.shared.beginBackgroundTask { [weak self] in self?.finishSending() }
        Task {
            do { try await server.start(); sendNext() } catch { message = "Could not offer the media: \(error.localizedDescription)"; finishSending() }
        }
    }

    private func sendNext() {
        guard let note = queue.first else {
            message = "\(sent) card\(sent == 1 ? "" : "s") added to AnkiMobile"
            return finishSending()
        }
        var fields = note.fields
        for m in note.media {
            if let data = m.data { fields[m.field] = server.offer(data, as: m.filename) } else if let url = m.url { fields[m.field] = url }
        }
        let filled = fields.filter { !$0.value.isEmpty }.sorted { $0.key < $1.key }.map { ("fld\($0.key)", $0.value) }
        openAnki("addnote", [("type", note.type), ("deck", note.deck)] + filled
            + [("tags", note.tags.joined(separator: " ")), ("dupes", "1"), ("x-success", "mannengo-probe://added/\(note.id)")], waiting: .added(note.id))
    }

    private func finishSending() {
        waiting = nil
        server.stop()
        if background != .invalid { UIApplication.shared.endBackgroundTask(background); background = .invalid }
    }

    private func openAnki(_ action: String, _ parameters: [(String, String)], waiting: Waiting) {
        // Strict encoding: AnkiMobile shows a "+" for a space literally, and & or ? would end the field.
        let safe = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~")
        let query = parameters.map { "\($0)=\($1.addingPercentEncoding(withAllowedCharacters: safe)!)" }.joined(separator: "&")
        self.waiting = waiting
        UIApplication.shared.open(URL(string: "anki://x-callback-url/\(action)?\(query)")!) { opened in
            guard !opened else { return }
            let problem = "AnkiMobile could not be opened. Is it installed?"
            if waiting == .decks { return self.finishDecks(problem) }
            self.message = problem
            self.finishSending()
        }
    }

    /// AnkiMobile came back through one of our `x-success` links.
    func returned(with url: URL) {
        switch url.host() {
        case "decks" where waiting == .decks:
            waiting = .readingDecks
            whenActive { self.finishDecks(self.readDecks()) }
        case "added":
            guard let id = Int(url.lastPathComponent), waiting == .added(id) else { return }
            waiting = nil
            queue.removeAll { $0.id == id }
            sent += 1
            save()
            whenActive { self.sendNext() }
        default: break
        }
    }

    /// The app is in front again. Without an `x-success` shortly after, AnkiMobile did not confirm.
    func becameActive() {
        guard let expected = waiting, expected != .readingDecks else { return }
        Task {
            try? await Task.sleep(for: .seconds(1.5))
            guard waiting == expected, UIApplication.shared.applicationState == .active else { return }
            if expected == .decks { return finishDecks("AnkiMobile did not return its decks.") }
            message = "AnkiMobile did not confirm the card. It is still waiting here; check AnkiMobile before sending again."
            finishSending()
        }
    }

    /// iOS only lets the app in front read what another app put on the clipboard, or open other apps.
    private func whenActive(_ work: @escaping () -> Void) {
        Task {
            while UIApplication.shared.applicationState != .active { try? await Task.sleep(for: .milliseconds(50)) }
            work()
        }
    }

    private func readDecks() -> String? {
        let type = "net.ankimobile.json"
        guard let data = UIPasteboard.general.data(forPasteboardType: type), !data.isEmpty,
              let info = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return "AnkiMobile's list could not be read. Allow both the request in AnkiMobile and pasting here."
        }
        UIPasteboard.general.setData(Data(), forPasteboardType: type) // as its manual asks
        // The manual doesn't describe the format, so accept plain names and objects with a name.
        func names(_ key: String) -> [String] {
            let list = info.first { $0.key.lowercased() == key }?.value as? [Any] ?? []
            return list.compactMap { $0 as? String ?? ($0 as? [String: Any])?["name"] as? String }
        }
        decks = names("decks")
        noteTypes = names("notetypes")
        UserDefaults.standard.set(decks, forKey: "ankiDecks")
        UserDefaults.standard.set(noteTypes, forKey: "ankiNoteTypes")
        return decks.isEmpty ? "AnkiMobile sent a list in an unknown format: \(info.keys.sorted().joined(separator: ", "))" : nil
    }
}

/// Serves the pictures and sound of the cards being sent, to this phone only, while sending.
private final class MediaServer {
    private var listener: NWListener?
    private var files: [String: Data] = [:]

    func start() async throws {
        let parameters = NWParameters.tcp
        parameters.requiredInterfaceType = .loopback
        let listener = try NWListener(using: parameters)
        listener.newConnectionHandler = { [weak self] connection in
            MainActor.assumeIsolated {
                connection.start(queue: .main)
                self?.receive(connection, Data())
            }
        }
        try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, any Error>) in
            var pending: CheckedContinuation<Void, any Error>? = done
            listener.stateUpdateHandler = { state in
                MainActor.assumeIsolated {
                    switch state {
                    case .ready: pending?.resume(); pending = nil
                    case .failed(let error): pending?.resume(throwing: error); pending = nil
                    default: break
                    }
                }
            }
            listener.start(queue: .main)
        }
        self.listener = listener
    }

    func offer(_ data: Data, as name: String) -> String {
        files[name] = data
        return "http://127.0.0.1:\(listener?.port?.rawValue ?? 0)/\(name)"
    }

    func stop() {
        listener?.cancel()
        listener = nil
        files = [:]
    }

    private func receive(_ connection: NWConnection, _ soFar: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 16_384) { [weak self] data, _, ended, error in
            MainActor.assumeIsolated {
                let request = soFar + (data ?? Data())
                if request.range(of: Data("\r\n\r\n".utf8)) != nil { self?.answer(connection, request) }
                else if ended || error != nil || request.count > 65_536 { connection.cancel() }
                else { self?.receive(connection, request) }
            }
        }
    }

    private func answer(_ connection: NWConnection, _ request: Data) {
        let words = String(decoding: request, as: UTF8.self).split(separator: "\r\n")[0].split(separator: " ")
        let file = words.count > 1 ? files[String(words[1].dropFirst())] : nil
        let kind = words.count > 1 && words[1].hasSuffix(".wav") ? "audio/wav" : "image/jpeg"
        var response = Data("HTTP/1.1 \(file == nil ? "404 Not Found" : "200 OK")\r\nContent-Type: \(kind)\r\nContent-Length: \(file?.count ?? 0)\r\nConnection: close\r\n\r\n".utf8)
        if words.first == "GET", let file { response += file }
        connection.send(content: response, completion: .contentProcessed { _ in connection.cancel() })
    }
}
