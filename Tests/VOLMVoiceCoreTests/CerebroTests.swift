import CryptoKit
import Foundation
import Testing
@testable import VOLMVoiceCore

/// Runs CerebroService against the fake OpenClaw of the Windows app (windows/scripts/fake-openclaw.mjs),
/// which needs Node.js; the suite is skipped without it.
private let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
private let fake = repo.appendingPathComponent("windows/scripts/fake-openclaw.mjs")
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

    static let best = "openrouter/nvidia/nemotron-3.5-super-vl:free"
    static let second = "openrouter/meta/muse-ember-1.1:free"

    func environment(ollama: Bool = false, daemon: String? = nil) -> [String: String] {
        var env = ProcessInfo.processInfo.environment
        env["FAKE_OPENCLAW_STATE"] = stateFile.path
        env["FAKE_OLLAMA"] = ollama ? "1" : "0"
        env["FAKE_DAEMON"] = daemon
        return env
    }

    func service(state: [String: Any]? = nil, ollama: Bool = false, daemon: String? = nil,
                 openURL: @escaping @Sendable (URL) -> Void = { _ in }, exchange: OpenRouterSignIn.Exchange? = nil) throws -> CerebroService {
        if let state {
            try JSONSerialization.data(withJSONObject: state).write(to: stateFile)
        }
        let env = environment(ollama: ollama, daemon: daemon)
        let cli = OpenClawCLI(executable: node!, prefix: [fake.path], environment: env)
        return CerebroService(locate: { cli }, openURL: openURL, exchange: exchange,
                              catalog: { throw URLError(.notConnectedToInternet) }, gatewayWait: .zero)
    }

    func saved() throws -> [String: Any] {
        try JSONSerialization.jsonObject(with: Data(contentsOf: stateFile)) as! [String: Any]
    }

    /// The models Mónica asked a question to, in order.
    func asked() throws -> [String] {
        ((try saved()["calls"] as? [String]) ?? []).filter { $0.hasPrefix("infer ") }
            .compactMap { $0.components(separatedBy: "--model ").last?.components(separatedBy: " ").first }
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
        #expect(result.status?.model == Self.best)
        #expect(result.status?.brain == "openrouter-free")
        #expect(urls.all.first?.hasPrefix("https://openrouter.ai/auth?callback_url=http%3A%2F%2F127.0.0.1%3A") == true)
        let state = try saved()
        #expect(state["lastKey"] as? String == "sk-or-v1-fake")
        #expect(!((state["calls"] as? [String]) ?? []).joined(separator: "\n").contains("sk-or-v1-fake"))
        // One question is enough: the free plan has 50 requests a day, and a scan would spend a good part.
        #expect(try asked() == [Self.best])
        #expect(state["fallbacks"] as? [String] == [Self.second, "openrouter/free"])
    }

    @Test func movesOnToTheNextFreeModelWhenOneIsDown() async throws {
        let s = try service(state: ["configured": true, "providers": ["openrouter"], "calls": [], "down": [Self.best], "fallbacks": ["anthropic/claude-opus-5"]])
        let result = await s.apply(brain: "openrouter-free", key: nil, model: nil, acceptRisk: false, onLine: { _ in })
        #expect(result.ok, "\(result.message)")
        #expect(result.status?.model == Self.second)
        #expect(try asked() == [Self.best, Self.second])
        // The paid model that was there as a fallback is gone.
        #expect(try saved()["fallbacks"] as? [String] == [Self.best, "openrouter/free"])
    }

    @Test func saysWhenTheFreeRequestsOfTheDayAreUsedUp() async throws {
        let s = try service(state: ["configured": true, "model": "groq/openai/gpt-oss-20b", "providers": ["openrouter", "groq"], "calls": [], "limited": true])
        let result = await s.apply(brain: "openrouter-free", key: nil, model: nil, acceptRisk: false, onLine: { _ in })
        #expect(!result.ok && result.message.contains("50 peticiones al día"), "\(result.message)")
        // The brain that worked stays.
        #expect(try saved()["model"] as? String == "groq/openai/gpt-oss-20b")
    }

    @Test func signsInAgainWhenTheSavedAccessNoLongerWorks() async throws {
        let router = FakeOpenRouter()
        let s = try service(state: ["configured": true, "providers": ["openrouter"], "calls": [], "lastKey": "old", "staleKey": "old"],
                            openURL: router.open, exchange: router.exchange)
        let result = await s.apply(brain: "openrouter-free", key: nil, model: nil, acceptRisk: false, onLine: { _ in })
        #expect(result.ok, "\(result.message)")
        #expect(try saved()["lastKey"] as? String == "sk-or-v1-fake")
        #expect(try asked() == [Self.best, Self.best])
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

    @Test func ollamaOffThenOn() async throws {
        let off = try await service().apply(brain: "ollama", key: nil, model: nil, acceptRisk: false, onLine: { _ in })
        #expect(!off.ok && off.message.contains("Ollama"))
        let on = try await service(ollama: true).apply(brain: "ollama", key: nil, model: nil, acceptRisk: false, onLine: { _ in })
        #expect(on.ok, "\(on.message)")
        #expect(on.status?.model == "ollama/gemma4:e4b")
        // Nothing leaves the Mac: no online model is left to step in.
        #expect(((try saved()["calls"] as? [String]) ?? []).contains("models fallbacks clear"))
    }

    @Test func switchingModelOnAConfiguredOpenClaw() async throws {
        let s = try service(state: ["configured": true, "model": "groq/openai/gpt-oss-20b", "providers": ["groq"], "calls": []])
        let result = await s.apply(brain: "groq", key: nil, model: nil, acceptRisk: false, onLine: { _ in })
        #expect(result.ok, "\(result.message)")
        #expect(result.status?.model == "groq/openai/gpt-oss-120b")
        #expect(((try saved()["calls"] as? [String]) ?? []).allSatisfy { !$0.hasPrefix("onboard") })
        let noKey = await s.apply(brain: "gemini", key: nil, model: nil, acceptRisk: false, onLine: { _ in })
        #expect(!noKey.ok && noKey.message.contains("clave"))
        #expect(await s.models("groq").contains("groq/openai/gpt-oss-120b"))
    }

    @Test func changesToTheFreeModelPickedInTheMenu() async throws {
        let ultra = "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free"
        let s = try service(state: ["configured": true, "model": Self.best, "providers": ["openrouter"], "calls": [],
                                    "fallbacks": [Self.second, "openrouter/free"], "down": [Self.second]])
        let current = await s.current()
        #expect(current.model == Self.best && current.connected)
        let busy = await s.apply(brain: "openrouter-free", key: nil, model: Self.second, acceptRisk: false, onLine: { _ in })
        #expect(!busy.ok && busy.message.hasPrefix("Muse Ember 1.1 no contesta ahora mismo."), "\(busy.message)")
        let paid = await s.apply(brain: "openrouter-free", key: nil, model: "openrouter/deepseek/deepseek-v4.1-flash", acceptRisk: false, onLine: { _ in })
        #expect(!paid.ok)
        #expect(try saved()["model"] as? String == Self.best)
        let result = await s.apply(brain: "openrouter-free", key: nil, model: ultra, acceptRisk: false, onLine: { _ in })
        #expect(result.ok, "\(result.message)")
        #expect(result.status?.model == ultra)
        #expect(!((try saved()["calls"] as? [String]) ?? []).contains { $0.hasPrefix("models fallbacks") })
    }

    // Found on a real Mac: every brain chosen was ignored, because the agent had a model of its own.
    @Test func removesTheModelSetOnTheAgentWhenAnotherBrainIsChosen() async throws {
        let s = try service(state: ["configured": true, "model": "groq/openai/gpt-oss-20b", "agentModel": "anthropic/claude-sonnet-5",
                                    "providers": ["openrouter", "groq"], "calls": []])
        let before = await s.status()
        #expect(before.model == "anthropic/claude-sonnet-5" && before.brain == nil && before.pinned)
        let result = await s.apply(brain: "openrouter-free", key: nil, model: nil, acceptRisk: false, onLine: { _ in })
        #expect(result.ok, "\(result.message)")
        #expect(result.status?.model == Self.best && result.status?.pinned == false)
        #expect(try saved()["agentModel"] == nil)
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
        let line = try service().terminalLine()
        #expect(line?.hasSuffix("fake-openclaw.mjs onboard") == true || line?.hasSuffix("fake-openclaw.mjs' onboard") == true)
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
