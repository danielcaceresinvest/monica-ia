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

    func service(state: [String: Any]? = nil, ollama: Bool = false) throws -> CerebroService {
        if let state {
            try JSONSerialization.data(withJSONObject: state).write(to: stateFile)
        }
        var env = ProcessInfo.processInfo.environment
        env["FAKE_OPENCLAW_STATE"] = stateFile.path
        env["FAKE_OLLAMA"] = ollama ? "1" : "0"
        let cli = OpenClawCLI(executable: node!, prefix: [fake.path], environment: env)
        return CerebroService(locate: { cli })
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

    @Test func freeOpenRouterModelsAreScanned() async throws {
        let result = try await service().apply(brain: "openrouter-free", key: "sk-or", model: nil, acceptRisk: true, onLine: { _ in })
        #expect(result.ok, "\(result.message)")
        #expect(result.status?.model == "openrouter/z-ai/glm-5.3:free")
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
        let result = await s.apply(brain: "claude-plan", key: nil, model: nil, acceptRisk: false, onLine: { _ in })
        #expect(result.ok, "\(result.message)")
        #expect(result.status?.model == "anthropic/claude-sonnet-5-5")
        #expect(((try saved()["calls"] as? [String]) ?? []).allSatisfy { !$0.hasPrefix("onboard") })
        let noKey = await s.apply(brain: "openai-key", key: nil, model: nil, acceptRisk: false, onLine: { _ in })
        #expect(!noKey.ok && noKey.message.contains("clave"))
        #expect(await s.models("groq").contains("groq/openai/gpt-oss-120b"))
    }

    @Test func terminalLineIsQuoted() throws {
        let line = try service().terminalLine(brain: "claude-plan", wizard: false)
        #expect(line?.hasSuffix("models auth login --provider anthropic") == true)
        #expect(shellLine(["/Users/Ana María/bin/openclaw", "it's"]) == "'/Users/Ana María/bin/openclaw' 'it'\\''s'")
    }

    @Test func failureReadsOpenClawsReason() {
        let stderr = "[openclaw] Reason: No credentials were written.\n[openclaw] Debug: set OPENCLAW_DEBUG=1\n[openclaw] Try: openclaw doctor"
        #expect(failure("No se pudo guardar la clave", CLIResult(code: 1, stdout: "", stderr: stderr)) == "No se pudo guardar la clave: No credentials were written.")
        #expect(failure("Falló", CLIResult(code: 1, stdout: "{\n\"ok\": false\n}", stderr: "boom")) == "Falló: boom")
        #expect(!readable("{") && !readable("],") && readable("[openclaw] Reason: x"))
    }
}
