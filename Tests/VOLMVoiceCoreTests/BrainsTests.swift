import Foundation
import Testing
@testable import VOLMVoiceCore

@Suite struct BrainsTests {
    @Test func catalogIsConsistent() {
        #expect(Set(Brains.all.map(\.id)).count == Brains.all.count)
        #expect(Brains.all.contains { $0.group == .free })
        #expect(Brains.all.contains { $0.group == .paid })
        for b in Brains.all {
            if b.access == .key { #expect(b.keyURL?.scheme == "https", "\(b.id)") }
            // Featured brains sign in in the browser, with their own flow; the rest need a terminal command.
            if b.access == .login, !b.featured { #expect(!b.login.isEmpty, "\(b.id)") }
            if b.featured { #expect(b.access == .login && b.keyURL == nil && b.button?.hasPrefix("Entrar con ") == true, "\(b.id)") }
            if b.access == .local { #expect(b.downloadURL?.scheme == "https", "\(b.id)") }
            for m in b.suggested { #expect(m.hasPrefix("\(b.provider)/"), "\(m)") }
        }
    }

    @Test func brainOfAModel() {
        #expect(Brains.forModel("groq/openai/gpt-oss-120b")?.id == "groq")
        #expect(Brains.forModel("openrouter/z-ai/glm-5.3:free")?.id == "openrouter-free")
        #expect(Brains.forModel("openrouter/auto")?.id == "other")
        #expect(Brains.forModel("anthropic/claude-opus-5")?.id == "claude-key")
        #expect(Brains.forModel("anthropic/claude-opus-5", providers: ["claude-cli"])?.id == "claude-plan")
        #expect(Brains.forModel("openai/gpt-6-astra", providers: ["openai"])?.id == "chatgpt-plan")
        #expect(Brains.forModel("ollama/gemma4:e4b")?.id == "ollama")
        #expect(Brains.forModel("mistral/large") == nil)
        #expect(Brains.forModel(nil) == nil)
    }

    @Test func picksSuggestedModelElseFirst() {
        let groq = Brains.find("groq")!
        #expect(Brains.pickModel(groq, offered: ["groq/a", "groq/openai/gpt-oss-20b", "groq/openai/gpt-oss-120b"]) == "groq/openai/gpt-oss-120b")
        #expect(Brains.pickModel(groq, offered: ["groq/a"]) == "groq/a")
        #expect(Brains.pickModel(groq, offered: []) == nil)
        #expect(Brains.pickModel(Brains.find("openrouter-free")!, offered: ["openrouter/auto", "openrouter/x/y:free"]) == "openrouter/x/y:free")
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
        #expect(Set(Brains.all.filter(\.featured).map(\.id)) == Set(Brains.signIn))
        #expect(Brains.claudeArgs(firstTime: true).contains("--install-daemon"))
        #expect(Brains.claudeArgs(firstTime: false).contains("--skip-daemon"))
        #expect(Brains.claudeArgs(firstTime: false).contains("anthropic-cli"))
        let (verifier, challenge) = OpenRouterSignIn.pkce()
        #expect(verifier.count == 43 && challenge.count == 43 && !verifier.contains("="))
        let url = OpenRouterSignIn.authorizeURL(callback: "http://127.0.0.1:5000/openrouter?state=abc", challenge: challenge).absoluteString
        #expect(url == "https://openrouter.ai/auth?callback_url=http%3A%2F%2F127.0.0.1%3A5000%2Fopenrouter%3Fstate%3Dabc&code_challenge=\(challenge)&code_challenge_method=S256")
        let raw = "\u{1B}[2m│\u{1B}[0m\n\u{1B}[32m◇\u{1B}[0m  Browser will open.\r\n\u{1B}]8;;https://x\u{07}link\u{1B}]8;;\u{07}\r◒  Waiting…\n^D"
        #expect(terminalLines(raw) == ["Browser will open.", "link", "Waiting…"])
        #expect(urlIn("Open: https://auth.openai.com/oauth/authorize?a=1&b=2 now")?.absoluteString == "https://auth.openai.com/oauth/authorize?a=1&b=2")
        #expect(urlIn("nothing") == nil)
        #expect(ClaudeCode.signedIn("{\n  \"loggedIn\": true\n}"))
        #expect(!ClaudeCode.signedIn("{\"loggedIn\": false}"))
        #expect(ClaudeCode.candidates(home: "/Users/ana", path: "/usr/bin").first == "/Users/ana/.local/bin/claude")
    }
}
