import CryptoKit
import Foundation
import Testing
@testable import VOLMVoiceCore

/// Runs CerebroService against the fake OpenClaw of the Windows app (windows/scripts/fake-openclaw.mjs),
/// which needs Node.js; the suite is skipped without it.
private let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
private let fake = repo.appendingPathComponent("windows/scripts/fake-openclaw.mjs")
private let fakeClaude = repo.appendingPathComponent("windows/scripts/fake-claude.mjs")
private let node: URL? = ["/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node"]
    .first { FileManager.default.isExecutableFile(atPath: $0) }.map(URL.init(fileURLWithPath:))

private final class Lines: @unchecked Sendable {
    private let lock = NSLock()
    private var items: [String] = []
    func add(_ line: String) { lock.lock(); items.append(line); lock.unlock() }
    var all: [String] { lock.lock(); defer { lock.unlock() }; return items }
}

@Suite(.enabled(if: node != nil && FileManager.default.fileExists(atPath: fake.path)))
struct CerebroTests {
    let stateFile = FileManager.default.temporaryDirectory.appendingPathComponent("volm-cerebro-\(UUID().uuidString).json")

    func environment(ollama: Bool = false, login: String? = nil, daemon: String? = nil) -> [String: String] {
        var env = ProcessInfo.processInfo.environment
        env["FAKE_OPENCLAW_STATE"] = stateFile.path
        env["FAKE_OLLAMA"] = ollama ? "1" : "0"
        env["FAKE_LOGIN"] = login
        env["FAKE_DAEMON"] = daemon
        return env
    }

    func service(state: [String: Any]? = nil, ollama: Bool = false, login: String? = nil, daemon: String? = nil,
                 openURL: @escaping @Sendable (URL) -> Void = { _ in }, exchange: OpenRouterSignIn.Exchange? = nil,
                 claude: (@Sendable () -> OpenClawCLI?)? = nil, claudeInstaller: (URL, [String])? = nil) throws -> CerebroService {
        if let state {
            try JSONSerialization.data(withJSONObject: state).write(to: stateFile)
        }
        let env = environment(ollama: ollama, login: login, daemon: daemon)
        let cli = OpenClawCLI(executable: node!, prefix: [fake.path], environment: env)
        let fakeClaudeCLI = OpenClawCLI(executable: node!, prefix: [fakeClaude.path], environment: env)
        return CerebroService(locate: { cli }, openURL: openURL, exchange: exchange,
                              locateClaude: claude ?? { fakeClaudeCLI }, claudeInstaller: claudeInstaller, gatewayWait: .zero)
    }

    func saved() throws -> [String: Any] {
        try JSONSerialization.jsonObject(with: Data(contentsOf: stateFile)) as! [String: Any]
    }

    @Test func missingOpenClaw() async {
        let s = CerebroService(locate: { nil })
        #expect(await s.status().found == false)
        #expect(await s.apply(brain: "groq", key: "k", model: nil, acceptRisk: true, onLine: { _ in }).ok == false)
    }

    @Test func freshSetupNeedsTheRiskAccepted() async throws {
        let s = try service()
        let status = await s.status()
        #expect(status.found && !status.configured && status.version == "2026.0.0-fake")
        let refused = await s.apply(brain: "groq", key: "gsk_secret", model: nil, acceptRisk: false, onLine: { _ in })
        #expect(!refused.ok && refused.message.contains("aviso"))
    }

    @Test func freshSetupWithAKey() async throws {
        let s = try service()
        let lines = Lines()
        let result = await s.apply(brain: "groq", key: "gsk_secret", model: nil, acceptRisk: true, onLine: { lines.add($0) })
        #expect(result.ok, "\(result.message)")
        #expect(result.status?.model == "groq/openai/gpt-oss-120b")
        #expect(result.status?.ready == true)
        let state = try saved()
        #expect(state["lastKey"] as? String == "gsk_secret")
        let calls = (state["calls"] as? [String]) ?? []
        #expect(!calls.joined(separator: "\n").contains("gsk_secret"))
        #expect(calls.contains { $0.hasPrefix("onboard") && $0.contains("--auth-choice skip") })
        #expect(lines.all.contains("Guardando la clave…"))
    }

    @Test func signsInToOpenRouterWithoutAKey() async throws {
        let router = FakeOpenRouter()
        let urls = Lines()
        let result = try await service(openURL: router.open, exchange: router.exchange)
            .apply(brain: "openrouter-free", key: nil, model: nil, acceptRisk: true, onURL: { urls.add($0.absoluteString) }, onLine: { _ in })
        #expect(result.ok, "\(result.message)")
        #expect(result.status?.model == "openrouter/z-ai/glm-5.3:free")
        #expect(result.status?.brain == "openrouter-free")
        #expect(urls.all.first?.hasPrefix("https://openrouter.ai/auth?callback_url=http%3A%2F%2F127.0.0.1%3A") == true)
        let state = try saved()
        #expect(state["lastKey"] as? String == "sk-or-v1-fake")
        #expect(!((state["calls"] as? [String]) ?? []).joined(separator: "\n").contains("sk-or-v1-fake"))
    }

    // Issue #21: systemd refuses a unit folder others can write to.
    @Test func explainsAGatewayServiceThatWillNotInstall() async throws {
        let router = FakeOpenRouter()
        let urls = Lines()
        let result = try await service(daemon: "unsafe", openURL: router.open, exchange: router.exchange)
            .apply(brain: "openrouter-free", key: nil, model: nil, acceptRisk: true, onURL: { urls.add($0.absoluteString) }, onLine: { _ in })
        #expect(!result.ok)
        #expect(result.message.contains("chmod go-w \"/home/ana/.config/systemd/user\""), "\(result.message)")
        #expect(!result.message.contains("Backup"))
        #expect(urls.all.isEmpty)
        #expect(try saved()["configured"] as? Bool == true)
    }

    @Test func installsTheGatewayServiceAFailedSetupLeftOut() async throws {
        _ = await (try service(daemon: "unsafe")).apply(brain: "openrouter-free", key: nil, model: nil, acceptRisk: true, onLine: { _ in })
        let router = FakeOpenRouter()
        let s = try service(openURL: router.open, exchange: router.exchange)
        #expect(await s.status().running == false)
        let result = await s.apply(brain: "openrouter-free", key: nil, model: nil, acceptRisk: true, onLine: { _ in })
        #expect(result.ok, "\(result.message)")
        #expect(result.message.hasPrefix("Listo"))
        #expect(result.status?.running == true && result.status?.service == true)
        let calls = (try saved()["calls"] as? [String]) ?? []
        #expect(calls.contains("gateway install --json"))
        #expect(calls.filter { $0.hasPrefix("onboard") }.count == 1)
    }

    @Test func doesNotSayReadyWhenTheGatewayDoesNotAnswer() async throws {
        let s = try service(state: ["configured": true, "gatewayDown": true, "model": "groq/openai/gpt-oss-20b", "providers": ["groq"], "calls": []])
        let result = await s.apply(brain: "groq", key: nil, model: nil, acceptRisk: false, onLine: { _ in })
        #expect(!result.ok)
        #expect(result.message.contains("Gateway de OpenClaw no responde"), "\(result.message)")
        #expect(!((try saved()["calls"] as? [String]) ?? []).contains("gateway install --json"))
    }

    @Test func stopsWhenOpenRouterComesBackForged() async throws {
        let router = FakeOpenRouter(state: "forged")
        let result = try await service(openURL: router.open, exchange: router.exchange)
            .apply(brain: "openrouter-free", key: nil, model: nil, acceptRisk: true, onLine: { _ in })
        #expect(!result.ok && result.message.contains("OpenRouter"))
    }

    @Test func cancelsASignInWaitingForTheBrowser() async throws {
        let s = try service()
        let lines = Lines()
        async let result = s.apply(brain: "openrouter-free", key: nil, model: nil, acceptRisk: true, onLine: { lines.add($0) })
        for _ in 0..<300 where !lines.all.contains("Abriendo OpenRouter en el navegador…") { try await Task.sleep(for: .milliseconds(100)) }
        s.cancel()
        let r = await result
        #expect(!r.ok && r.message == "Cancelado.")
    }

    @Test func signsInToChatGPTInAHiddenTerminal() async throws {
        let lines = Lines(), urls = Lines()
        let result = try await service().apply(brain: "chatgpt-plan", key: nil, model: nil, acceptRisk: true,
                                               onURL: { urls.add($0.absoluteString) }, onLine: { lines.add($0) })
        #expect(result.ok, "\(result.message)")
        #expect(result.status?.model == "openai/gpt-6-astra")
        #expect(result.status?.brain == "chatgpt-plan")
        #expect(((try saved()["calls"] as? [String]) ?? []).contains("models auth login --provider openai --set-default"))
        #expect(lines.all.contains("Browser will open for OpenAI authentication."))
        #expect(urls.all == ["https://auth.openai.com/oauth/authorize?client=fake"])
    }

    @Test func cancelsAChatGPTSignInThatNeverComesBack() async throws {
        let s = try service(login: "hang")
        let lines = Lines()
        async let result = s.apply(brain: "chatgpt-plan", key: nil, model: nil, acceptRisk: true, onLine: { lines.add($0) })
        for _ in 0..<300 where !lines.all.contains("Browser will open for OpenAI authentication.") { try await Task.sleep(for: .milliseconds(100)) }
        s.cancel()
        let r = await result
        #expect(!r.ok && r.message == "Cancelado.")
    }

    @Test func signsInToClaudeCodeAndUsesTheClaudePlan() async throws {
        let lines = Lines()
        let result = try await service().apply(brain: "claude-plan", key: nil, model: nil, acceptRisk: true, onLine: { lines.add($0) })
        #expect(result.ok, "\(result.message)")
        #expect(result.status?.model == "anthropic/claude-opus-5-5")
        #expect(result.status?.brain == "claude-plan")
        #expect(result.status?.ready == true)
        let state = try saved()
        #expect((state["claudeCalls"] as? [String]) == ["auth status --json", "auth login --claudeai", "auth status --json"])
        #expect(((state["calls"] as? [String]) ?? []).contains { $0.hasPrefix("onboard") && $0.contains("--auth-choice anthropic-cli") && $0.contains("--install-daemon") })
        #expect(lines.all.contains("Sesión iniciada en Claude."))
    }

    @Test func installsClaudeCodeWhenMissing() async throws {
        let marker = stateFile.deletingPathExtension().appendingPathExtension("claude")
        let env = environment()
        let fakeClaudeCLI = OpenClawCLI(executable: node!, prefix: [fakeClaude.path], environment: env)
        let lines = Lines()
        let s = try service(claude: { FileManager.default.fileExists(atPath: marker.path) ? fakeClaudeCLI : nil },
                            claudeInstaller: (URL(fileURLWithPath: "/usr/bin/touch"), [marker.path]))
        let result = await s.apply(brain: "claude-plan", key: nil, model: nil, acceptRisk: true, onLine: { lines.add($0) })
        #expect(result.ok, "\(result.message)")
        #expect(lines.all.contains("Instalando Claude Code, el programa oficial de Anthropic…"))
        try? FileManager.default.removeItem(at: marker)
    }

    @Test func movesToTheClaudePlanKeepingTheGatewayService() async throws {
        let s = try service(state: ["configured": true, "model": "groq/openai/gpt-oss-20b", "providers": ["groq"], "claudeLoggedIn": true, "calls": []])
        let result = await s.apply(brain: "claude-plan", key: nil, model: nil, acceptRisk: false, onLine: { _ in })
        #expect(result.ok, "\(result.message)")
        let state = try saved()
        #expect((state["claudeCalls"] as? [String]) == ["auth status --json"])
        #expect(((state["calls"] as? [String]) ?? []).contains { $0.contains("--auth-choice anthropic-cli") && $0.contains("--skip-daemon") })
    }

    @Test func ollamaOffThenOn() async throws {
        let off = try await service().apply(brain: "ollama", key: nil, model: nil, acceptRisk: false, onLine: { _ in })
        #expect(!off.ok && off.message.contains("Ollama"))
        let on = try await service(ollama: true).apply(brain: "ollama", key: nil, model: nil, acceptRisk: false, onLine: { _ in })
        #expect(on.ok, "\(on.message)")
        #expect(on.status?.model == "ollama/gemma4:e4b")
    }

    @Test func switchingModelOnAConfiguredOpenClaw() async throws {
        let s = try service(state: ["configured": true, "model": "groq/openai/gpt-oss-20b", "providers": ["groq", "anthropic"], "calls": []])
        let result = await s.apply(brain: "claude-key", key: nil, model: nil, acceptRisk: false, onLine: { _ in })
        #expect(result.ok, "\(result.message)")
        #expect(result.status?.model == "anthropic/claude-sonnet-5-5")
        #expect(((try saved()["calls"] as? [String]) ?? []).allSatisfy { !$0.hasPrefix("onboard") })
        let noKey = await s.apply(brain: "openai-key", key: nil, model: nil, acceptRisk: false, onLine: { _ in })
        #expect(!noKey.ok && noKey.message.contains("clave"))
        #expect(await s.models("groq").contains("groq/openai/gpt-oss-120b"))
    }

    @Test func bringsBackAnArchivedConversation() async throws {
        let key = "agent:main:voz"
        _ = try service(state: ["configured": true, "archived": true, "providers": [], "calls": []])
        let cli = OpenClawCLI(executable: node!, prefix: [fake.path], environment: environment())
        let logs = Lines()
        #expect(await SessionRestore.run(cli, key: key, log: { logs.add($0) }))
        #expect(try saved()["archived"] as? Bool == false)
        #expect(logs.all == ["session restore: agent:main:voz is back from the archive"])
        // Once it is back there is nothing to change.
        #expect(await SessionRestore.run(cli, key: key, log: { logs.add($0) }))
        #expect(((try saved()["calls"] as? [String]) ?? []).filter { $0.contains("sessions.patch") }.count == 1)
    }

    @Test func saysWhenAnArchivedConversationWillNotComeBack() async throws {
        _ = try service(state: ["configured": true, "archived": true, "archiveStuck": true, "providers": [], "calls": []])
        let cli = OpenClawCLI(executable: node!, prefix: [fake.path], environment: environment())
        let logs = Lines()
        #expect(await !SessionRestore.run(cli, key: "agent:main:voz", log: { logs.add($0) }))
        #expect(logs.all.first?.contains("failed") == true)
    }

    @Test func readsOpenClawsReasonForARefusedPrompt() {
        let details = "Session \"agent:main:voz\" is archived. Restore it before starting new work."
        let reason = ACPCodec.errorReason(["code": -32603, "message": "Internal error", "data": ["details": details]])
        #expect(reason == details && SessionRestore.isArchived(reason))
        #expect(ACPCodec.errorReason(["message": "Internal error"]) == "Internal error")
        #expect(!SessionRestore.isArchived("Internal error"))
    }

    @Test func terminalLineIsQuoted() throws {
        let line = try service().terminalLine(brain: "chatgpt-plan", wizard: false)
        #expect(line?.hasSuffix("models auth login --provider openai --set-default") == true)
        #expect(shellLine(["/Users/Ana María/bin/openclaw", "it's"]) == "'/Users/Ana María/bin/openclaw' 'it'\\''s'")
    }

    @Test func failureReadsOpenClawsReason() {
        let stderr = "[openclaw] Reason: No credentials were written.\n[openclaw] Debug: set OPENCLAW_DEBUG=1\n[openclaw] Try: openclaw doctor"
        #expect(failure("No se pudo guardar la clave", CLIResult(code: 1, stdout: "", stderr: stderr)) == "No se pudo guardar la clave: No credentials were written.")
        #expect(failure("Falló", CLIResult(code: 1, stdout: "{\n\"ok\": false\n}", stderr: "boom")) == "Falló: boom")
        #expect(!readable("{") && !readable("],") && readable("[openclaw] Reason: x"))
    }
}

/// Plays the browser and OpenRouter: «signs in» by calling the callback with a code, and swaps that
/// code for a key only when the PKCE verifier matches the challenge of the sign-in address.
private final class FakeOpenRouter: @unchecked Sendable {
    private let lock = NSLock()
    private var challenge = ""
    private let forgedState: String?

    init(state: String? = nil) { forgedState = state }

    var open: @Sendable (URL) -> Void {
        { [self] url in
            let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
            lock.lock(); challenge = items.first { $0.name == "code_challenge" }?.value ?? ""; lock.unlock()
            guard let raw = items.first(where: { $0.name == "callback_url" })?.value, var callback = URLComponents(string: raw) else { return }
            var query = callback.queryItems ?? []
            if let forgedState { query = query.map { $0.name == "state" ? URLQueryItem(name: "state", value: forgedState) : $0 } }
            callback.queryItems = query + [URLQueryItem(name: "code", value: "the-code")]
            let target = callback.url!
            Task { _ = try? await URLSession.shared.data(from: target) }
        }
    }

    var exchange: OpenRouterSignIn.Exchange {
        { [self] body in
            let json = try JSONSerialization.jsonObject(with: body) as? [String: String] ?? [:]
            let verifier = json["code_verifier"] ?? ""
            let hashed = OpenRouterSignIn.base64URL(Data(SHA256.hash(data: Data(verifier.utf8))))
            lock.lock(); let expected = challenge; lock.unlock()
            let ok = json["code"] == "the-code" && hashed == expected
            let reply: [String: Any] = ok ? ["key": "sk-or-v1-fake"] : ["error": ["message": "bad verifier"]]
            return (try JSONSerialization.data(withJSONObject: reply), ok ? 200 : 403)
        }
    }
}
