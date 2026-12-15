import Foundation

/// One of OpenRouter's free models.
public struct FreeModel: Identifiable, Equatable, Sendable {
    /// As OpenClaw names it: `openrouter/<maker>/<model>:free`.
    public let id: String
    public let name: String
    public let maker: String
    /// What sets it apart, in plain words, for the recommended ones.
    public let note: String?

    public init(id: String, name: String, maker: String, note: String? = nil) {
        self.id = id
        self.name = name
        self.maker = maker
        self.note = note
    }
}

/// The «Modelo» menu: OpenRouter's free models, which ones Mónica recommends, and how the menu names
/// them. Pure data and helpers. Mirrors windows/src/main/freeModels.ts.
public enum FreeModels {
    /// OpenRouter's public list of models; reading it needs no account.
    public static let listURL = URL(string: "https://openrouter.ai/api/v1/models")!

    /// Best first, weighing how often each one answers. All of them can use tools.
    public static let recommended = [
        FreeModel(id: "openrouter/nvidia/nemotron-3.5-super-vl:free", name: "Nemotron 3.5 Super VL", maker: "NVIDIA"),
        FreeModel(id: "openrouter/meta/muse-ember-1.1:free", name: "Muse Ember 1.1", maker: "Meta", note: "el más rápido"),
        FreeModel(id: "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free", name: "Nemotron 3 Ultra", maker: "NVIDIA", note: "más grande y más lento"),
    ]

    public static let automatic = FreeModel(id: Brains.openRouterFree, name: "Automático", maker: "")

    /// Free, but of no use here: it only calls tools and never writes an answer.
    static let silent = ["scaledown/toolcall:free"]

    /// Mónica's instructions and tools already take some 40 000 tokens.
    static let minContext = 100_000.0

    /// The free models Mónica can use, from OpenRouter's public list.
    public static func parse(_ json: Any?) -> [FreeModel] {
        guard let list = (json as? [String: Any])?["data"] as? [Any] else { return [] }
        var models: [FreeModel] = []
        for case let item as [String: Any] in list {
            // `~` marks a second name for a model that is also listed under its own.
            guard let id = item["id"] as? String, id.hasSuffix(":free"), !id.hasPrefix("~"), !silent.contains(id) else { continue }
            let pricing = item["pricing"] as? [String: Any]
            guard number(pricing?["prompt"]) == 0, number(pricing?["completion"]) == 0 else { continue }
            guard let supported = item["supported_parameters"] as? [String], supported.contains("tools") else { continue }
            guard let context = number(item["context_length"]), context >= minContext else { continue }
            // «NVIDIA: Nemotron 3.5 Super VL (free)»
            let full = ((item["name"] as? String) ?? id)
                .replacingOccurrences(of: #"\s*\(free\)\s*$"#, with: "", options: [.regularExpression, .caseInsensitive])
            var name = full, maker = ""
            if let colon = full.range(of: ": ") {
                maker = String(full[..<colon.lowerBound])
                name = String(full[colon.upperBound...])
            }
            models.append(FreeModel(id: "openrouter/\(id)", name: name.trimmingCharacters(in: .whitespaces), maker: maker))
        }
        return models
    }

    private static func number(_ value: Any?) -> Double? {
        if let text = value as? String { return Double(text) }
        return (value as? NSNumber)?.doubleValue
    }

    /// What to offer: the recommended ones OpenRouter still has, then the rest. A free DeepSeek goes
    /// first whenever there is one. Without OpenRouter's list, the recommended ones.
    public static func choices(_ offered: [FreeModel]?) -> (main: [FreeModel], more: [FreeModel]) {
        guard let offered, !offered.isEmpty else { return (recommended + [automatic], []) }
        let main = offered.filter { $0.id.hasPrefix("openrouter/deepseek/") }
            + recommended.filter { known in offered.contains { $0.id == known.id } }
        return (main + [automatic], offered.filter { model in !main.contains { $0.id == model.id } })
    }

    /// A model's name for the user, also for one set up outside Mónica.
    public static func name(of id: String, offered: [FreeModel]?) -> String {
        if let known = ([automatic] + (offered ?? []) + recommended).first(where: { $0.id == id }) { return known.name }
        let last = id.components(separatedBy: "/").last ?? id
        return last.hasSuffix(":free") ? String(last.dropLast(5)) : last
    }
}

/// What the «Modelo» menu shows.
public struct ModelMenu: Equatable, Sendable {
    public struct Entry: Identifiable, Equatable, Sendable {
        public let id: String
        public let label: String
        public let checked: Bool
    }

    /// OpenClaw has been asked; until then the menu cannot say which model is in use.
    public var known = false
    /// There is an OpenRouter account to use the free models with.
    public var connected = false
    public var current: String?
    /// OpenRouter's free models, or nil when its list could not be read.
    public var offered: [FreeModel]?
    /// The model Mónica is changing to.
    public var switching: String?

    public init(known: Bool = false, connected: Bool = false, current: String? = nil, offered: [FreeModel]? = nil, switching: String? = nil) {
        self.known = known
        self.connected = connected
        self.current = current
        self.offered = offered
        self.switching = switching
    }

    public var label: String {
        if let switching { return "Cambiando a \(FreeModels.name(of: switching, offered: offered))…" }
        guard known else { return "Modelo" }
        return "Modelo: " + (current.map { FreeModels.name(of: $0, offered: offered) } ?? "sin elegir")
    }

    public var main: [Entry] {
        guard connected else { return [] }
        return FreeModels.choices(offered).main.enumerated().map { entry($0.element, first: $0.offset == 0) }
    }

    public var more: [Entry] {
        guard connected else { return [] }
        return FreeModels.choices(offered).more.map { entry($0, first: false) }
    }

    private func entry(_ model: FreeModel, first: Bool) -> Entry {
        var label = model.name
        if model.id == Brains.openRouterFree {
            label = "Automático: el que esté libre"
        } else {
            if !model.maker.isEmpty { label += " · \(model.maker)" }
            if first { label += " (recomendado)" } else if let note = model.note { label += " (\(note))" }
        }
        return Entry(id: model.id, label: label, checked: model.id == current)
    }

    /// What Mónica says after a change of model: the menu is closed by then.
    public func switchedText(ok: Bool, message: String, chosen: String) -> String {
        if ok {
            return chosen == Brains.openRouterFree ? "Ahora OpenRouter elige el modelo en cada pregunta."
                : "Ahora pienso con \(FreeModels.name(of: chosen, offered: offered))."
        }
        guard let current, current != chosen else { return message }
        return "\(message) Sigo con \(FreeModels.name(of: current, offered: offered))."
    }
}
