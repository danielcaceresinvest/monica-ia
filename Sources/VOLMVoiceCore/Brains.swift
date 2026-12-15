import Foundation

/// The "brain" behind Mónica: which model OpenClaw uses, and how to set it up. The same catalog as
/// `windows/src/main/brains.ts`; change both together.
public struct Brain: Identifiable, Equatable, Sendable {
    /// How the user connects a brain: with a free API key, with a program on this Mac, or by signing in.
    public enum Access: String, Sendable { case key, local, login }

    public let id: String
    public let label: String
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
    /// On the main screen, with a sign-in button; the rest are under «Avanzado».
    public var featured = false
    /// The sign-in button's text, for featured brains.
    public var button: String? = nil
}

public enum Brains {
    /// OpenRouter's router of free models: always there, whichever models come and go.
    public static let openRouterFree = "openrouter/free"

    /// Every brain here is free: Mónica does not offer paid plans or paid keys.
    public static let all: [Brain] = [
        Brain(id: "ollama", label: "En tu ordenador (Ollama)", provider: "ollama", access: .local,
              summary: "Un modelo que funciona en tu propio ordenador, sin internet. Necesita Ollama y un equipo con bastante memoria.",
              cost: "Gratis", privacy: "Nada sale de tu ordenador", speed: "Depende de tu equipo", tools: "Regular con modelos pequeños",
              downloadURL: URL(string: "https://ollama.com/download")),
        Brain(id: "openrouter-free", label: "OpenRouter, modelos gratis", provider: "openrouter", access: .login,
              summary: "Te creas una cuenta gratis en OpenRouter (con Google, GitHub o tu correo) y Mónica usa sus modelos gratuitos. Cada pregunta gasta una petición, o varias si tiene que buscar algo o usar otras herramientas.",
              cost: "Gratis, 50 peticiones al día", privacy: "Los proveedores gratuitos pueden guardar lo que preguntas", speed: "Variable",
              tools: "Según el modelo",
              suggested: FreeModels.recommended.map(\.id) + [openRouterFree],
              featured: true, button: "Entrar con OpenRouter"),
        Brain(id: "groq", label: "Groq", provider: "groq", access: .key,
              summary: "Modelos abiertos en servidores muy rápidos, ideal para hablar. La cuota gratuita basta para el uso diario.",
              cost: "Cuota gratis con límites", privacy: "En la nube de Groq", speed: "Muy rápido", tools: "Buenas",
              keyURL: URL(string: "https://console.groq.com/keys"), suggested: ["groq/openai/gpt-oss-120b", "groq/openai/gpt-oss-20b"]),
        Brain(id: "gemini", label: "Google Gemini", provider: "google", access: .key,
              summary: "Los modelos de Google. La clave de Google AI Studio tiene una cuota gratuita.",
              cost: "Cuota gratis con límites", privacy: "En el plan gratis, Google puede usar lo que preguntas para mejorar sus productos",
              speed: "Rápido", tools: "Buenas", keyURL: URL(string: "https://aistudio.google.com/apikey"),
              suggested: ["google/gemini-3.8-flash", "google/gemini-4-argon"]),
    ]

    public static func find(_ id: String) -> Brain? { all.first { $0.id == id } }

    /// The OpenClaw agent a session key belongs to: `main` for `agent:main:voz`.
    public static func agent(of sessionKey: String) -> String {
        let parts = sessionKey.components(separatedBy: ":")
        return parts.count > 2 && parts[0] == "agent" && !parts[1].isEmpty ? parts[1] : "main"
    }

    /// The brain a model belongs to; nil for one set up outside Mónica, such as a paid model.
    public static func forModel(_ model: String?) -> Brain? {
        guard let model, let provider = model.split(separator: "/").first.map(String.init) else { return nil }
        if provider == "openrouter" { return model == openRouterFree || model.hasSuffix(":free") ? find("openrouter-free") : nil }
        return all.first { $0.provider == provider }
    }

    /// The model to use from what the provider offers: a suggested one, else the first that fits.
    public static func pickModel(_ brain: Brain, offered: [String]) -> String? {
        brain.suggested.first { offered.contains($0) } ?? offered.first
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

    /// Asks one model one short question, without the Gateway, to see that it answers. This replaces
    /// `openclaw models scan`, which tries every free model: more than a dozen of the 50 requests a day
    /// that OpenRouter gives for free, gone before the first question.
    /// It asks for some thinking, as a real turn does: without `--thinking` OpenClaw turns it off here,
    /// and several free models refuse that.
    public static func tryModelArgs(_ model: String) -> [String] {
        ["infer", "model", "run", "--local", "--thinking", "low", "--model", model, "--prompt", "Responde solo: hola", "--json"]
    }

    public enum AccountProblem: Sendable { case unauthorized, limit }

    /// What a failed try says about the account, when it is not just that model.
    public static func accountProblem(stdout: String, stderr: String) -> AccountProblem? {
        let text = stdout + "\n" + stderr
        func has(_ pattern: String) -> Bool { text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil }
        if has(#"\b401\b|No API key found"#) { return .unauthorized }
        // «429 Provider returned error … temporarily rate-limited upstream» is that model being busy, not
        // this account running out: that one says «Rate limit exceeded: free-models-per-day».
        if has(#"free-models-per-|rate limit exceeded"#) { return .limit }
        return nil
    }

    /// Model ids from `openclaw models list --json`.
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
