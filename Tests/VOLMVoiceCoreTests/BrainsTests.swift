import Foundation
import Testing
@testable import VOLMVoiceCore

@Suite struct BrainsTests {
    @Test func catalogIsConsistent() {
        #expect(Set(Brains.all.map(\.id)).count == Brains.all.count)
        #expect(Brains.all.filter(\.featured).map(\.id) == ["openrouter-free"])
        for b in Brains.all {
            if b.access == .key { #expect(b.keyURL?.scheme == "https", "\(b.id)") }
            #expect(b.cost.lowercased().contains("gratis"), "\(b.id)")
            if b.featured { #expect(b.access == .login && b.keyURL == nil && b.button?.hasPrefix("Entrar con ") == true, "\(b.id)") }
            if b.access == .local { #expect(b.downloadURL?.scheme == "https", "\(b.id)") }
            for m in b.suggested { #expect(m.hasPrefix("\(b.provider)/"), "\(m)") }
        }
        for m in Brains.find("openrouter-free")!.suggested { #expect(m == "openrouter/free" || m.hasSuffix(":free"), "\(m)") }
    }

    @Test func brainOfAModel() {
        #expect(Brains.forModel("groq/openai/gpt-oss-120b")?.id == "groq")
        #expect(Brains.forModel("openrouter/z-ai/glm-5.3:free")?.id == "openrouter-free")
        #expect(Brains.forModel("openrouter/free")?.id == "openrouter-free")
        // Paid models set up outside Mónica belong to no brain of hers.
        #expect(Brains.forModel("openrouter/auto") == nil)
        #expect(Brains.forModel("anthropic/claude-opus-5") == nil)
        #expect(Brains.forModel("openai/gpt-6-astra") == nil)
        #expect(Brains.forModel("ollama/gemma4:e4b")?.id == "ollama")
        #expect(Brains.forModel("mistral/large") == nil)
        #expect(Brains.forModel(nil) == nil)
    }

    @Test func agentOfASession() {
        #expect(Brains.agent(of: "agent:main:voz") == "main")
        #expect(Brains.agent(of: "agent:casa:voz") == "casa")
        #expect(Brains.agent(of: "voz") == "main")
    }

    @Test func picksSuggestedModelElseFirst() {
        let groq = Brains.find("groq")!
        #expect(Brains.pickModel(groq, offered: ["groq/a", "groq/openai/gpt-oss-20b", "groq/openai/gpt-oss-120b"]) == "groq/openai/gpt-oss-120b")
        #expect(Brains.pickModel(groq, offered: ["groq/a"]) == "groq/a")
        #expect(Brains.pickModel(groq, offered: []) == nil)
    }

    @Test func onboardingNeverCarriesAKey() {
        let args = Brains.onboardArgs(installDaemon: true)
        #expect(args.contains("--non-interactive") && args.contains("--accept-risk") && args.contains("--install-daemon"))
        #expect(!args.joined(separator: " ").contains("api-key"))
        #expect(Brains.onboardArgs(installDaemon: false).contains("--skip-daemon"))
        let ollama = Brains.ollamaArgs(model: "ollama/gemma4:e4b", firstTime: false)
        #expect(ollama.contains("gemma4:e4b") && ollama.contains("--skip-daemon"))
    }

    @Test func readsJSONAfterLogLines() {
        #expect((Brains.parseJSONTail("[info] starting\nUpdated config\n{\n  \"ok\": true\n}\n") as? [String: Any])?["ok"] as? Bool == true)
        #expect((Brains.parseJSONTail("[sqlite] slow\n{\"a\": 1}") as? [String: Any])?["a"] as? Int == 1)
        #expect(Brains.parseJSONTail("no json") == nil)
        #expect(Brains.modelIds(["count": 2, "models": [["key": "groq/a"], ["key": "groq/b"]]]) == ["groq/a", "groq/b"])
        #expect(Brains.modelIds([["id": "~z-ai/glm-latest:free"], ["id": "z-ai/glm-5.3:free"]], provider: "openrouter")
            == ["openrouter/z-ai/glm-latest:free", "openrouter/z-ai/glm-5.3:free"])
        let state = Brains.gatewayState(["config": ["cli": ["exists": true]], "rpc": ["ok": false]])
        #expect(state.configured && !state.running && !state.service)
        #expect(Brains.gatewayState(["service": ["loaded": true]]).service)
    }

    // The output of issue #21, from a Linux whose systemd unit folder was group-writable.
    @Test func explainsWhyTheGatewayServiceDidNotInstall() {
        let stderr = "Gateway service install failed: SERVICE_DEFINITION_UNKNOWN: [unsafe-permissions] The service directory (~/.config/systemd/user) or its nearest existing ancestor \"/home/insider/.config/systemd/user\" is group/world-writable. Inspect ownership and permissions locally.\nTip: rerun `openclaw gateway install` after fixing the error."
        let stdout = "Updated ~/.openclaw/openclaw.json\nBackup: ~/.openclaw/openclaw.json.bak\n{\"ok\":false,\"phase\":\"daemon-install\"}"
        #expect(Brains.serviceProblem(stdout: stdout, stderr: stderr)
            == "OpenClaw no instala su servicio porque otros usuarios pueden escribir en /home/insider/.config/systemd/user. "
            + "Si esa carpeta es tuya, quítales el permiso con chmod go-w \"/home/insider/.config/systemd/user\" (sin -R ni sudo) y vuelve a pulsar el botón.")
        #expect(Brains.serviceProblem(stdout: "", stderr: "Gateway service install failed: launchctl bootstrap failed")
            == "OpenClaw no ha podido instalar su servicio, el Gateway: launchctl bootstrap failed")
        #expect(Brains.serviceProblem(stdout: "{\"ok\":false,\"phase\":\"daemon-install\"}", stderr: "")
            == "OpenClaw no ha podido instalar su servicio, el Gateway.")
        #expect(Brains.serviceProblem(stdout: "", stderr: "[openclaw] Reason: No credentials were written.") == nil)
    }

    @Test func signInHelpers() {
        // What OpenClaw 2026.9.4 says for a key OpenRouter does not know.
        func said(_ reason: String) -> Brains.AccountProblem? {
            Brains.accountProblem(stdout: "", stderr: "No text output returned for provider \"openrouter\" model \"x\": \(reason)")
        }
        #expect(said("401 User not found..") == .unauthorized)
        #expect(said("429 Rate limit exceeded: free-models-per-day") == .limit)
        // Seen with Gemma: that model is busy, and the account still has requests left.
        #expect(said("429 Provider returned error\ngoogle/gemma-4-31b-it:free is temporarily rate-limited upstream.") == nil)
        #expect(said("503 Provider returned error") == nil)
        let (verifier, challenge) = OpenRouterSignIn.pkce()
        #expect(verifier.count == 43 && challenge.count == 43 && !verifier.contains("="))
        let url = OpenRouterSignIn.authorizeURL(callback: "http://127.0.0.1:5000/openrouter?state=abc", challenge: challenge).absoluteString
        #expect(url == "https://openrouter.ai/auth?callback_url=http%3A%2F%2F127.0.0.1%3A5000%2Fopenrouter%3Fstate%3Dabc&code_challenge=\(challenge)&code_challenge_method=S256")
    }
}
