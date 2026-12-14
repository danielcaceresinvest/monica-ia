import Foundation

/// The "brain" behind Mónica: which model OpenClaw uses, and how to set it up. The same catalog as
/// `windows/src/main/brains.ts`; change both together.
public struct Brain: Identifiable, Equatable, Sendable {
    /// How the user connects a brain: with an API key, with a program on this Mac, or by signing in.
    public enum Access: String, Sendable { case key, local, login }
    public enum Group: String, Sendable { case free, paid }

    public let id: String
    public let label: String
    public let group: Group
    /// OpenClaw's provider id.
    public let provider: String
    public let access: Access
    public let summary: String
    public let cost: String
    public let privacy: String
    public let speed: String
    /// How well it handles tools (mail, calendar, the web), which Mónica relies on.
    public let tools: String
    public var keyURL: URL? = nil
    public var downloadURL: URL? = nil
    /// Preferred models, best first; the first one the provider offers is picked.
    public var suggested: [String] = []
    /// Only free models of the provider (OpenRouter's `:free` ones).
    public var freeOnly = false
    /// For `login` brains: the OpenClaw command, run in Terminal, that signs in.
    public var login: [String] = []
    /// On the main screen, with a sign-in button; the rest are under «Avanzado».
    public var featured = false
    /// The sign-in button's text, for featured brains.
    public var button: String? = nil
    /// The provider name `openclaw models status` lists once signed in, when it is not `provider`.
    public var credential: String? = nil

    /// The name OpenClaw lists this brain's credentials under once it is connected.
    public var credentialName: String { credential ?? provider }
}

public enum Brains {
    public static let all: [Brain] = [
        Brain(id: "ollama", label: "En tu ordenador (Ollama)", group: .free, provider: "ollama", access: .local,
              summary: "Un modelo que funciona en tu propio ordenador, sin internet. Necesita Ollama y un equipo con bastante memoria.",
              cost: "Gratis", privacy: "Nada sale de tu ordenador", speed: "Depende de tu equipo", tools: "Regular con modelos pequeños",
              downloadURL: URL(string: "https://ollama.com/download")),
        Brain(id: "openrouter-free", label: "OpenRouter, modelos gratis", group: .free, provider: "openrouter", access: .login,
              summary: "Te creas una cuenta gratis en OpenRouter (con Google, GitHub o tu correo) y Mónica usa sus modelos gratuitos. OpenClaw prueba cuáles saben usar herramientas y se queda con el mejor.",
              cost: "Gratis, con límite diario", privacy: "Los proveedores gratuitos pueden guardar lo que preguntas", speed: "Variable",
              tools: "Según el modelo; se prueban antes", freeOnly: true, featured: true, button: "Entrar con OpenRouter"),
        Brain(id: "groq", label: "Groq", group: .free, provider: "groq", access: .key,
              summary: "Modelos abiertos en servidores muy rápidos, ideal para hablar. La cuota gratuita basta para el uso diario.",
              cost: "Cuota gratis con límites", privacy: "En la nube de Groq", speed: "Muy rápido", tools: "Buenas",
              keyURL: URL(string: "https://console.groq.com/keys"), suggested: ["groq/openai/gpt-oss-120b", "groq/openai/gpt-oss-20b"]),
        Brain(id: "gemini", label: "Google Gemini", group: .free, provider: "google", access: .key,
              summary: "Los modelos de Google. La clave de Google AI Studio tiene una cuota gratuita.",
              cost: "Cuota gratis con límites", privacy: "En el plan gratis, Google puede usar lo que preguntas para mejorar sus productos",
              speed: "Rápido", tools: "Buenas", keyURL: URL(string: "https://aistudio.google.com/apikey"),
              suggested: ["google/gemini-3.8-flash", "google/gemini-4-argon"]),
        Brain(id: "claude-plan", label: "Claude, con tu suscripción", group: .paid, provider: "anthropic", access: .login,
              summary: "Usa tu plan Pro o Max de Claude a través de Claude Code, el programa oficial de Anthropic. Si no lo tienes, Mónica lo instala; después inicias sesión en el navegador.",
              cost: "Incluido en tu plan de Claude", privacy: "En la nube de Anthropic", speed: "Rápido", tools: "Excelentes",
              suggested: ["anthropic/claude-sonnet-5-5", "anthropic/claude-opus-5-5", "anthropic/claude-opus-5"],
              featured: true, button: "Entrar con Claude", credential: "claude-cli"),
        Brain(id: "claude-key", label: "Claude, con clave API", group: .paid, provider: "anthropic", access: .key,
              summary: "Claude de Anthropic, pagando por uso con una clave de la consola de Anthropic.",
              cost: "Pago por uso", privacy: "En la nube de Anthropic", speed: "Rápido", tools: "Excelentes",
              keyURL: URL(string: "https://console.anthropic.com/settings/keys"),
              suggested: ["anthropic/claude-sonnet-5-5", "anthropic/claude-opus-5-5", "anthropic/claude-opus-5"]),
        Brain(id: "chatgpt-plan", label: "ChatGPT, con tu suscripción", group: .paid, provider: "openai", access: .login,
              summary: "Usa tu plan de ChatGPT (Plus, Pro, Business…). Inicias sesión una vez en el navegador.",
              cost: "Incluido en tu plan de ChatGPT", privacy: "En la nube de OpenAI", speed: "Rápido", tools: "Excelentes",
              suggested: ["openai/gpt-6-astra", "openai/gpt-5.5"], login: ["models", "auth", "login", "--provider", "openai", "--set-default"],
              featured: true, button: "Entrar con ChatGPT"),
        Brain(id: "openai-key", label: "OpenAI, con clave API", group: .paid, provider: "openai", access: .key,
              summary: "Los modelos de OpenAI, pagando por uso con una clave de su plataforma.",
              cost: "Pago por uso", privacy: "En la nube de OpenAI", speed: "Rápido", tools: "Excelentes",
              keyURL: URL(string: "https://platform.openai.com/api-keys"), suggested: ["openai/gpt-6-astra", "openai/gpt-5.6-luna"]),
        Brain(id: "other", label: "Otro proveedor", group: .paid, provider: "", access: .login,
              summary: "Cualquiera de los más de 80 proveedores de OpenClaw (Mistral, DeepSeek, xAI…), con su asistente de configuración.",
              cost: "Según el proveedor", privacy: "Según el proveedor", speed: "Según el proveedor", tools: "Según el modelo",
              login: ["models", "auth", "add"]),
    ]

    public static func find(_ id: String) -> Brain? { all.first { $0.id == id } }

    /// The brains on the main screen: the user signs in in the browser and pastes nothing.
    public static let signIn = ["openrouter-free", "chatgpt-plan", "claude-plan"]

    /// The brain a model belongs to, from its provider and the credentials OpenClaw has. A Claude model
    /// runs on the Claude plan when OpenClaw has a Claude Code login; OpenAI keys and ChatGPT sign-ins
    /// look the same, so an OpenAI model counts as the ChatGPT plan, the usual way in.
    public static func forModel(_ model: String?, providers: [String] = []) -> Brain? {
        guard let model, let provider = model.split(separator: "/").first.map(String.init) else { return nil }
        if provider == "openrouter" { return find(model.hasSuffix(":free") ? "openrouter-free" : "other") }
        if provider == "anthropic" { return find(providers.contains("claude-cli") ? "claude-plan" : "claude-key") }
        if provider == "openai" { return find("chatgpt-plan") }
        return all.first { $0.provider == provider && !$0.featured } ?? all.first { $0.provider == provider }
    }

    /// Connects a Claude plan: OpenClaw checks that Claude Code is signed in and runs Claude models
    /// through it. The first time it also does OpenClaw's own first setup.
    public static func claudeArgs(firstTime: Bool) -> [String] {
        ["onboard", "--non-interactive", "--accept-risk", "--auth-choice", "anthropic-cli"]
            + (firstTime ? ["--flow", "quickstart", "--mode", "local", "--install-daemon"] : ["--skip-daemon"])
            + ["--skip-channels", "--json"]
    }

    /// The model to use from what the provider offers: a suggested one, else the first that fits.
    public static func pickModel(_ brain: Brain, offered: [String]) -> String? {
        let usable = brain.freeOnly ? offered.filter { $0.hasSuffix(":free") } : offered
        return brain.suggested.first { usable.contains($0) } ?? usable.first
    }

    /// OpenClaw's first setup: a local Gateway as a service, no provider yet. Keys go in afterwards
    /// through standard input, never on a command line.
    public static func onboardArgs(installDaemon: Bool) -> [String] {
        ["onboard", "--non-interactive", "--accept-risk", "--flow", "quickstart", "--mode", "local",
         installDaemon ? "--install-daemon" : "--skip-daemon", "--skip-channels", "--auth-choice", "skip", "--json"]
    }

    /// Connects Ollama: OpenClaw finds the local server and, without a model, picks one that can use tools.
    public static func ollamaArgs(model: String?, firstTime: Bool) -> [String] {
        var args = ["onboard", "--non-interactive", "--accept-risk", "--auth-choice", "ollama"]
        if let model { args += ["--custom-model-id", model.hasPrefix("ollama/") ? String(model.dropFirst(7)) : model] }
        args += firstTime ? ["--flow", "quickstart", "--mode", "local", "--install-daemon"] : ["--skip-daemon"]
        return args + ["--skip-channels", "--json"]
    }

    /// The JSON a command printed last: OpenClaw writes log lines before it.
    public static func parseJSONTail(_ output: String) -> Any? {
        let lines = output.components(separatedBy: "\n")
        for i in stride(from: lines.count - 1, through: 0, by: -1) {
            guard let first = lines[i].first, first == "{" || first == "[" else { continue }
            let text = lines[i...].joined(separator: "\n")
            if let data = text.data(using: .utf8), let value = try? JSONSerialization.jsonObject(with: data) { return value }
        }
        return nil
    }

    /// Model ids from `openclaw models list --json` or `openclaw models scan --json`.
    public static func modelIds(_ json: Any?, provider: String? = nil) -> [String] {
        let list: [Any]
        if let array = json as? [Any] { list = array }
        else if let object = json as? [String: Any] { list = (object["models"] as? [Any]) ?? (object["candidates"] as? [Any]) ?? [] }
        else { list = [] }
        var ids: [String] = []
        for item in list {
            let raw = (item as? String) ?? ((item as? [String: Any])?["key"] as? String) ?? ((item as? [String: Any])?["id"] as? String)
            guard var id = raw else { continue }
            if id.hasPrefix("~") { id.removeFirst() }
            if let provider, !id.hasPrefix("\(provider)/") { id = "\(provider)/\(id)" }
            if !ids.contains(id) { ids.append(id) }
        }
        return ids
    }

    /// What `openclaw gateway status --json` says about the local setup.
    public static func gatewayState(_ json: Any?) -> (configured: Bool, running: Bool, service: Bool) {
        let g = json as? [String: Any]
        let configured = ((g?["config"] as? [String: Any])?["cli"] as? [String: Any])?["exists"] as? Bool ?? false
        let running = (g?["rpc"] as? [String: Any])?["ok"] as? Bool ?? false
        let service = (g?["service"] as? [String: Any])?["loaded"] as? Bool ?? false
        return (configured, running, service)
    }

    /// Why OpenClaw could not install its Gateway service, in words for the user, or nil when that is
    /// not what failed. Onboarding writes its config first and installs the service last, so this
    /// failure leaves OpenClaw configured with nothing running.
    public static func serviceProblem(stdout: String, stderr: String) -> String? {
        let text = (stderr + "\n" + stdout).replacingOccurrences(of: #"\x{1B}\[[0-9;]*m"#, with: "", options: .regularExpression)
        let phase = (parseJSONTail(stdout) as? [String: Any])?["phase"] as? String
        let marker = #"(?i)service install failed|SERVICE_DEFINITION_"#
        guard phase == "daemon-install" || text.range(of: marker, options: .regularExpression) != nil else { return nil }
        // systemd refuses a unit folder others can write to; OpenClaw names the folder that is too open.
        if let m = text.range(of: #"\[unsafe-permissions\][^\n]*?"[^"\n]+""#, options: .regularExpression) {
            let quoted = text[m]
            let dir = String(quoted[quoted.index(after: quoted.dropLast().lastIndex(of: "\"")!)..<quoted.index(before: quoted.endIndex)])
            return "OpenClaw no instala su servicio porque otros usuarios pueden escribir en \(dir). "
                + "Si esa carpeta es tuya, quítales el permiso con chmod go-w \"\(dir)\" (sin -R ni sudo) y vuelve a pulsar el botón."
        }
        let line = text.components(separatedBy: "\n").map { $0.trimmingCharacters(in: .whitespaces) }
            .first { $0.range(of: marker, options: .regularExpression) != nil }
        let reason = line?.replacingOccurrences(of: #"(?i)^.*?failed:\s*"#, with: "", options: .regularExpression)
        return "OpenClaw no ha podido instalar su servicio, el Gateway" + (reason.map { ": \($0)" } ?? ".")
    }
}
