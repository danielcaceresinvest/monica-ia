import CryptoKit
import Foundation
import Network

/// Stops a setup in progress: the programs it runs and a sign-in waiting for the browser.
public final class CancelToken: @unchecked Sendable {
    private let lock = NSLock()
    private var handlers: [() -> Void] = []
    private var cancelled = false

    public init() {}

    public var isCancelled: Bool { lock.lock(); defer { lock.unlock() }; return cancelled }

    public func cancel() {
        lock.lock()
        if cancelled { lock.unlock(); return }
        cancelled = true
        let run = handlers
        handlers = []
        lock.unlock()
        run.forEach { $0() }
    }

    /// Runs `handler` on cancel, right away if already cancelled.
    func onCancel(_ handler: @escaping () -> Void) {
        lock.lock()
        if cancelled { lock.unlock(); handler(); return }
        handlers.append(handler)
        lock.unlock()
    }
}

public struct SignInError: Error, Sendable {
    public let message: String
}

/// OpenRouter's PKCE sign-in, which Mónica runs itself: the browser comes back to a one-off server on
/// this Mac with a code, and OpenRouter swaps it for a key that goes straight to OpenClaw. The user
/// never sees it. Mirrors windows/src/main/signIn.ts.
public enum OpenRouterSignIn {
    static let authorize = URL(string: "https://openrouter.ai/auth")!
    static let keys = URL(string: "https://openrouter.ai/api/v1/auth/keys")!

    /// Swaps the code for a key: the JSON body to send, then OpenRouter's reply and status.
    public typealias Exchange = @Sendable (Data) async throws -> (Data, Int)

    public static func pkce() -> (verifier: String, challenge: String) {
        var bytes = [UInt8](repeating: 0, count: 32)
        for i in bytes.indices { bytes[i] = UInt8.random(in: 0...255) }
        let verifier = base64URL(Data(bytes))
        return (verifier, base64URL(Data(SHA256.hash(data: Data(verifier.utf8)))))
    }

    public static func authorizeURL(callback: String, challenge: String) -> URL {
        // Like a browser form: everything but unreserved characters encoded, so the callback's own
        // query survives as one value.
        let unreserved = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
        func encode(_ s: String) -> String { s.addingPercentEncoding(withAllowedCharacters: unreserved) ?? s }
        return URL(string: "\(authorize.absoluteString)?callback_url=\(encode(callback))&code_challenge=\(encode(challenge))&code_challenge_method=S256")!
    }

    static let liveExchange: Exchange = { body in
        var request = URLRequest(url: keys, timeoutInterval: 30)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpBody = body
        let (data, response) = try await URLSession.shared.data(for: request)
        return (data, (response as? HTTPURLResponse)?.statusCode ?? 0)
    }

    /// Signs in in the browser and returns the key OpenRouter issues for Mónica.
    public static func signIn(openURL: @escaping @Sendable (URL) -> Void, exchange: Exchange? = nil,
                              cancel: CancelToken? = nil, timeout: TimeInterval = 600) async throws -> String {
        let (verifier, challenge) = pkce()
        let state = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
        let code = try await waitForCode(state: state, challenge: challenge, openURL: openURL, cancel: cancel, timeout: timeout)
        let body = try JSONSerialization.data(withJSONObject: ["code": code, "code_verifier": verifier, "code_challenge_method": "S256"])
        let data: Data, status: Int
        do {
            (data, status) = try await (exchange ?? liveExchange)(body)
        } catch {
            throw SignInError(message: "No se pudo hablar con OpenRouter: \(error.localizedDescription)")
        }
        let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        guard (200..<300).contains(status), let key = json?["key"] as? String, !key.isEmpty else {
            let reason = (json?["error"] as? String) ?? ((json?["error"] as? [String: Any])?["message"] as? String)
            throw SignInError(message: "OpenRouter no ha dado la clave (\(status)\(reason.map { ": \($0)" } ?? "")).")
        }
        return key
    }

    private static func waitForCode(state: String, challenge: String, openURL: @escaping @Sendable (URL) -> Void,
                                    cancel: CancelToken?, timeout: TimeInterval) async throws -> String {
        let params = NWParameters.tcp
        params.requiredLocalEndpoint = NWEndpoint.hostPort(host: "127.0.0.1", port: .any)
        let listener: NWListener
        do { listener = try NWListener(using: params) } catch { throw SignInError(message: "No se pudo esperar a OpenRouter: \(error)") }
        let queue = DispatchQueue(label: "studio.volm.voice.openrouter")

        final class Once: @unchecked Sendable {
            let lock = NSLock()
            var done = false
            func claim() -> Bool { lock.lock(); defer { lock.unlock() }; if done { return false }; done = true; return true }
        }
        let once = Once()

        return try await withCheckedThrowingContinuation { continuation in
            let finish: @Sendable (Result<String, Error>) -> Void = { result in
                guard once.claim() else { return }
                listener.cancel()
                continuation.resume(with: result)
            }
            listener.stateUpdateHandler = { state0 in
                switch state0 {
                case .ready:
                    guard let port = listener.port?.rawValue else { return }
                    let callback = "http://127.0.0.1:\(port)/openrouter?state=\(state)"
                    openURL(authorizeURL(callback: callback, challenge: challenge))
                case .failed(let error):
                    finish(.failure(SignInError(message: "No se pudo esperar a OpenRouter: \(error)")))
                default:
                    break
                }
            }
            listener.newConnectionHandler = { connection in
                connection.start(queue: queue)
                connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { data, _, _, _ in
                    let request = data.flatMap { String(data: $0, encoding: .utf8) } ?? ""
                    let target = request.components(separatedBy: "\r\n").first?.split(separator: " ").dropFirst().first.map(String.init) ?? "/"
                    let url = URLComponents(string: "http://127.0.0.1\(target)")
                    let query = Dictionary((url?.queryItems ?? []).map { ($0.name, $0.value ?? "") }, uniquingKeysWith: { a, _ in a })
                    func reply(_ status: String, _ title: String, _ text: String) {
                        let html = "<!doctype html><html lang=\"es\"><head><meta charset=\"utf-8\"><title>\(title)</title>"
                            + "<style>body{font:16px system-ui,sans-serif;margin:15vh auto;max-width:28em;text-align:center;color:#222}</style>"
                            + "</head><body><h1>\(title)</h1><p>\(text)</p></body></html>"
                        let body = Data(html.utf8)
                        let head = "HTTP/1.1 \(status)\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: \(body.count)\r\nConnection: close\r\n\r\n"
                        connection.send(content: Data(head.utf8) + body, completion: .contentProcessed { _ in connection.cancel() })
                    }
                    guard url?.path == "/openrouter" else {
                        reply("404 Not Found", "No encontrado", "")
                        return
                    }
                    guard query["state"] == state, let code = query["code"], !code.isEmpty else {
                        reply("400 Bad Request", "No se pudo entrar", "Vuelve a Mónica e inténtalo otra vez.")
                        finish(.failure(SignInError(message: "OpenRouter no ha dado permiso.")))
                        return
                    }
                    reply("200 OK", "Listo", "Ya puedes cerrar esta pestaña y volver a Mónica.")
                    finish(.success(code))
                }
            }
            cancel?.onCancel { finish(.failure(SignInError(message: "Cancelado."))) }
            queue.asyncAfter(deadline: .now() + timeout) {
                finish(.failure(SignInError(message: "No ha llegado la respuesta de OpenRouter.")))
            }
            listener.start(queue: queue)
        }
    }

    static func base64URL(_ data: Data) -> String {
        data.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }
}

/// Claude Code, Anthropic's official program: OpenClaw runs Claude models through it to use the
/// user's Claude plan. Mónica finds it, installs it with Anthropic's installer, and checks the login.
public enum ClaudeCode {
    public static let installLine = "curl -fsSL --proto '=https' --tlsv1.2 https://claude.ai/install.sh | bash"

    public static func candidates(home: String, path: String?) -> [String] {
        ["\(home)/.local/bin/claude", "\(home)/.claude/local/claude", "/opt/homebrew/bin/claude", "/usr/local/bin/claude"]
            + (path ?? "").split(separator: ":").map { "\($0)/claude" }
    }

    /// Claude Code as a command, or nil when it is not installed.
    public static func locate(environment: [String: String] = ProcessInfo.processInfo.environment) -> OpenClawCLI? {
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        guard let found = candidates(home: home, path: environment["PATH"]).first(where: { FileManager.default.isExecutableFile(atPath: $0) })
        else { return nil }
        return OpenClawCLI(executable: URL(fileURLWithPath: found), environment: environment)
    }

    /// Whether `claude auth status --json` reports a signed-in account.
    public static func signedIn(_ stdout: String) -> Bool {
        (Brains.parseJSONTail(stdout) as? [String: Any])?["loggedIn"] as? Bool == true
    }
}

/// Readable lines from terminal output: no colours, cursor moves, spinners or box drawing.
public func terminalLines(_ text: String) -> [String] {
    var t = text
    // ICU regular expressions: \x{1B} is the escape character.
    for pattern in [#"\x{1B}\][^\x{07}\x{1B}]*(\x{07}|\x{1B}\\)"#, #"\x{1B}\[[0-?]*[ -/]*[@-~]"#, #"\x{1B}[@-_]"#] {
        t = t.replacingOccurrences(of: pattern, with: "", options: .regularExpression)
    }
    return t.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
        .components(separatedBy: "\n")
        .map { line in
            line.replacingOccurrences(of: #"[\x{00}-\x{08}\x{0B}-\x{1F}\x{7F}]"#, with: "", options: .regularExpression)
                .replacingOccurrences(of: #"^[\s│┃|◇◆●○■□▪┌└├─╭╰◒◐◓◑⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]+"#, with: "", options: .regularExpression)
                .trimmingCharacters(in: .whitespaces)
        }
        .filter { !$0.isEmpty && $0 != "^D" }
}

/// The first web address in a line, for a «open it again» link when the browser did not open.
public func urlIn(_ line: String) -> URL? {
    guard let range = line.range(of: #"https://[^\s"'<>]+"#, options: .regularExpression) else { return nil }
    return URL(string: String(line[range]))
}
