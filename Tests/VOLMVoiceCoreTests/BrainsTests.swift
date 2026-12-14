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
            if b.access == .login { #expect(!b.login.isEmpty, "\(b.id)") }
            if b.access == .local { #expect(b.downloadURL?.scheme == "https", "\(b.id)") }
            for m in b.suggested { #expect(m.hasPrefix("\(b.provider)/"), "\(m)") }
        }
    }

    @Test func brainOfAModel() {
        #expect(Brains.forModel("groq/openai/gpt-oss-120b")?.id == "groq")
        #expect(Brains.forModel("openrouter/z-ai/glm-5.3:free")?.id == "openrouter-free")
        #expect(Brains.forModel("openrouter/auto")?.id == "other")
        #expect(Brains.forModel("anthropic/claude-opus-5")?.id == "claude-key")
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
        #expect(state.configured && !state.running)
    }
}
