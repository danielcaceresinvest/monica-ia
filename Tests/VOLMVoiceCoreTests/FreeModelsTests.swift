import Foundation
import Testing
@testable import VOLMVoiceCore

struct FreeModelsTests {
    static let best = FreeModels.recommended[0].id

    /// An entry of https://openrouter.ai/api/v1/models, cut down to what Mónica reads.
    static func entry(_ id: String, _ name: String, price: String = "0", context: Int = 1_000_000, tools: Bool = true) -> [String: Any] {
        ["id": id, "name": name, "context_length": context, "pricing": ["prompt": price, "completion": price],
         "supported_parameters": tools ? ["max_tokens", "tools"] : ["max_tokens"]]
    }

    static let list: [[String: Any]] = [
        entry("nvidia/nemotron-3.5-super-vl:free", "NVIDIA: Nemotron 3.5 Super VL (free)"),
        entry("google/gemma-4-26b-a4b-it:free", "Google: Gemma 4 26B A4B  (free)"),
        entry("~z-ai/glm-latest:free", "Z.ai: GLM Latest (free)"),
        entry("scaledown/toolcall:free", "ScaleDown: Toolcall (free)"),
        entry("some/no-tools:free", "Some: No Tools (free)", tools: false),
        entry("some/small:free", "Some: Small (free)", context: 32_000),
        entry("deepseek/deepseek-v4.1-flash", "DeepSeek: DeepSeek V4.1 Flash", price: "0.00000005"),
    ]

    @Test func keepsTheFreeOnesThatCanTalkAndUseTools() {
        #expect(FreeModels.parse(["data": Self.list]) == [
            FreeModel(id: "openrouter/nvidia/nemotron-3.5-super-vl:free", name: "Nemotron 3.5 Super VL", maker: "NVIDIA"),
            FreeModel(id: "openrouter/google/gemma-4-26b-a4b-it:free", name: "Gemma 4 26B A4B", maker: "Google"),
        ])
        #expect(FreeModels.parse(nil).isEmpty && FreeModels.parse(["data": "x"]).isEmpty)
    }

    @Test func aFreeDeepSeekGoesFirst() {
        let offered = FreeModels.parse(["data": Self.list + [Self.entry("deepseek/deepseek-v4.1-flash:free", "DeepSeek: DeepSeek V4.1 Flash (free)")]])
        #expect(FreeModels.choices(offered).main.map(\.name) == ["DeepSeek V4.1 Flash", "Nemotron 3.5 Super VL", "Automático"])
        #expect(FreeModels.choices(nil).main.count == FreeModels.recommended.count + 1)
    }

    @Test func menu() {
        var menu = ModelMenu(known: true, connected: true, current: Self.best, offered: FreeModels.parse(["data": Self.list]))
        #expect(menu.label == "Modelo: Nemotron 3.5 Super VL")
        #expect(menu.main.map(\.label) == ["Nemotron 3.5 Super VL · NVIDIA (recomendado)", "Automático: el que esté libre"])
        #expect(menu.main.map(\.checked) == [true, false])
        #expect(menu.more.map(\.label) == ["Gemma 4 26B A4B · Google"])
        let busy = menu.switchedText(ok: false, message: "Muse no contesta.", chosen: "openrouter/meta/muse-ember-1.1:free")
        #expect(busy == "Muse no contesta. Sigo con Nemotron 3.5 Super VL.")
        menu.switching = "openrouter/free"
        #expect(menu.label == "Cambiando a Automático…")
        let paid = ModelMenu(known: true, connected: false, current: "anthropic/claude-sonnet-5")
        #expect(paid.label == "Modelo: claude-sonnet-5" && paid.main.isEmpty && paid.more.isEmpty)
        #expect(ModelMenu().label == "Modelo")
    }
}
