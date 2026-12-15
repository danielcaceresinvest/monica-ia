import Foundation

/// Where OpenClaw and Mónica's brain stand.
public struct CerebroStatus: Equatable, Sendable {
    public var found = false
    public var path: String?
    public var version: String?
    /// OpenClaw has its first setup (openclaw.json exists).
    public var configured = false
    /// The Gateway answers.
    public var running = false
    /// The Gateway's service (launchd, systemd or a scheduled task) is installed.
    public var service = false
    /// The default model, as `provider/model`.
    public var model: String?
    public var brain: String?
    /// OpenClaw checked that the model's credentials work.
    public var ready = false
    /// The model is set on Mónica's own agent, where it wins over OpenClaw's default.
    public var pinned = false
    /// The models OpenClaw turns to when that one fails.
    public var fallbacks: [String] = []
    /// Providers that already have credentials.
    public var providers: [String] = []
    public init() {}
}

public struct CerebroResult: Sendable {
    public var ok: Bool
    public var message: String
    public var status: CerebroStatus?
}

public struct CLIResult: Sendable {
    public var code: Int32
    public var stdout: String
    public var stderr: String
}

/// Runs one program to the end, collecting its output. Never throws: a failure to start is code -1.
public func runProcess(_ executable: URL, _ arguments: [String], environment: [String: String], input: String? = nil,
                       timeout: TimeInterval = 120, cancel: CancelToken? = nil,
                       onLine: (@Sendable (String) -> Void)? = nil) async -> CLIResult {
    final class Box: @unchecked Sendable {
        let lock = NSLock()
        var out = Data(), err = Data(), partial = "", done = false
    }
    let box = Box()
    let process = Process()
    process.executableURL = executable
    process.arguments = arguments
    process.environment = environment
    let outPipe = Pipe(), errPipe = Pipe(), inPipe = Pipe()
    process.standardOutput = outPipe
    process.standardError = errPipe
    process.standardInput = input == nil ? FileHandle.nullDevice : inPipe
    let feed: @Sendable (Data, Bool) -> Void = { data, isErr in
        box.lock.lock()
        if isErr { box.err.append(data) } else { box.out.append(data) }
        guard let onLine, let text = String(data: data, encoding: .utf8) else { box.lock.unlock(); return }
        box.partial += text
        var parts = box.partial.components(separatedBy: "\n")
        box.partial = parts.removeLast()
        box.lock.unlock()
        for line in parts { let l = line.trimmingCharacters(in: .whitespacesAndNewlines); if !l.isEmpty { onLine(l) } }
    }
    outPipe.fileHandleForReading.readabilityHandler = { h in let d = h.availableData; if !d.isEmpty { feed(d, false) } }
    errPipe.fileHandleForReading.readabilityHandler = { h in let d = h.availableData; if !d.isEmpty { feed(d, true) } }

    return await withCheckedContinuation { continuation in
        let finish: @Sendable (Int32, String?) -> Void = { code, note in
            box.lock.lock()
            if box.done { box.lock.unlock(); return }
            box.done = true
            box.lock.unlock()
            outPipe.fileHandleForReading.readabilityHandler = nil
            errPipe.fileHandleForReading.readabilityHandler = nil
            // Whatever is still in the pipes after the process ended.
            let restOut = outPipe.fileHandleForReading.readDataToEndOfFile()
            let restErr = errPipe.fileHandleForReading.readDataToEndOfFile()
            box.lock.lock()
            box.out.append(restOut)
            box.err.append(restErr)
            let tail = box.partial + (String(data: restOut, encoding: .utf8) ?? "")
            var stderr = String(data: box.err, encoding: .utf8) ?? ""
            if let note { stderr += "\n\(note)" }
            let result = CLIResult(code: code, stdout: String(data: box.out, encoding: .utf8) ?? "", stderr: stderr)
            box.lock.unlock()
            for line in tail.components(separatedBy: "\n") {
                let l = line.trimmingCharacters(in: .whitespacesAndNewlines)
                if !l.isEmpty { onLine?(l) }
            }
            continuation.resume(returning: result)
        }
        process.terminationHandler = { p in finish(p.terminationStatus, nil) }
        do {
            try process.run()
        } catch {
            finish(-1, String(describing: error))
            return
        }
        if let input {
            inPipe.fileHandleForWriting.write(Data(input.utf8))
            try? inPipe.fileHandleForWriting.close()
        }
        DispatchQueue.global().asyncAfter(deadline: .now() + timeout) {
            if process.isRunning {
                process.terminate()
                finish(-1, "timed out after \(Int(timeout)) s")
            }
        }
        cancel?.onCancel {
            if process.isRunning { process.terminate() }
            finish(-1, "cancelled")
        }
    }
}

/// `openclaw` as a command-line tool: the program, and arguments that come before ours.
public struct OpenClawCLI: Sendable {
    public var executable: URL
    public var prefix: [String] = []
    public var environment: [String: String]

    public init(executable: URL, prefix: [String] = [], environment: [String: String]) {
        self.executable = executable
        self.prefix = prefix
        self.environment = environment
    }

    public var label: String { ([executable.path] + prefix).joined(separator: " ") }

    public func run(_ args: [String], input: String? = nil,
                    timeout: TimeInterval = 120, cancel: CancelToken? = nil,
                    onLine: (@Sendable (String) -> Void)? = nil) async -> CLIResult {
        await runProcess(executable, prefix + args, environment: environment,
                         input: input, timeout: timeout, cancel: cancel, onLine: onLine)
    }

}

/// Sets up Mónica's brain through OpenClaw's own commands: installs it, does its first setup, saves a
/// provider key and picks the model. Mónica never edits openclaw.json. Mirrors windows/src/main/cerebro.ts.
public final class CerebroService: @unchecked Sendable {
    public static let installScript = "https://openclaw.ai/install-cli.sh"

    private let locate: @Sendable () -> OpenClawCLI?
    private let log: @Sendable (String) -> Void
    private let openURL: @Sendable (URL) -> Void
    private let exchange: OpenRouterSignIn.Exchange?
    private let agent: String
    private let catalog: Catalog
    /// OpenRouter's free models, kept for an hour.
    private var offered: (models: [FreeModel], at: Date)?
    private let lock = NSLock()
    private var busy = false
    private var current: CancelToken?

    /// How long to wait between checks for a Gateway that was just installed (tests use zero).
    private let gatewayWait: Duration

    /// Reads OpenRouter's public list of models.
    public typealias Catalog = @Sendable () async throws -> Data

    public static let liveCatalog: Catalog = {
        try await URLSession.shared.data(for: URLRequest(url: FreeModels.listURL, timeoutInterval: 15)).0
    }

    /// `openURL` opens the OpenRouter sign-in in the browser; `agent` is the OpenClaw agent Mónica talks
    /// to, which can have a model of its own; `exchange`, `catalog` and `gatewayWait` are for tests.
    public init(locate: @escaping @Sendable () -> OpenClawCLI?, log: @escaping @Sendable (String) -> Void = { _ in },
                openURL: @escaping @Sendable (URL) -> Void = { _ in }, agent: String = "main",
                exchange: OpenRouterSignIn.Exchange? = nil, catalog: @escaping Catalog = CerebroService.liveCatalog,
                gatewayWait: Duration = .seconds(3)) {
        self.locate = locate
        self.agent = agent
        self.catalog = catalog
        self.gatewayWait = gatewayWait
        self.log = log
        self.openURL = openURL
        self.exchange = exchange
    }

    /// Stops the setup in progress, such as a sign-in waiting for the browser.
    public func cancel() {
        lock.lock()
        let token = current
        lock.unlock()
        token?.cancel()
    }

    public func status() async -> CerebroStatus {
        var s = CerebroStatus()
        guard let cli = locate() else { return s }
        s.found = true
        s.path = cli.label
        async let version = cli.run(["--version"], timeout: 30)
        async let gateway = cli.run(["gateway", "status", "--json"], timeout: 30)
        async let models = modelInfo(cli)
        let v = await version, g = await gateway, info = await models
        s.version = v.stdout.trimmingCharacters(in: .whitespacesAndNewlines).components(separatedBy: "\n").last?
            .replacingOccurrences(of: "OpenClaw ", with: "")
        let state = Brains.gatewayState(Brains.parseJSONTail(g.stdout))
        s.configured = state.configured
        s.running = state.running
        s.service = state.service
        s.model = info.model
        s.pinned = info.pinned
        s.fallbacks = info.fallbacks
        s.providers = info.providers
        s.brain = Brains.forModel(s.model)?.id
        if s.model != nil, s.configured {
            s.ready = await cli.run(["models", "status"] + info.scope + ["--check"], timeout: 60).code == 0
        }
        return s
    }

    private struct ModelInfo: Sendable {
        var scope: [String]
        var model: String?
        var pinned = false
        var fallbacks: [String] = []
        var providers: [String] = []
    }

    /// What OpenClaw says about the model. One set on Mónica's agent wins over OpenClaw's default, so
    /// this asks about the agent. A session key with an agent OpenClaw does not know falls back to the
    /// default.
    private func modelInfo(_ cli: OpenClawCLI) async -> ModelInfo {
        var info = ModelInfo(scope: ["--agent", agent])
        var result = await cli.run(["models", "status"] + info.scope + ["--json"], timeout: 30)
        if result.code != 0 {
            info.scope = []
            result = await cli.run(["models", "status", "--json"], timeout: 30)
        }
        let json = Brains.parseJSONTail(result.stdout) as? [String: Any]
        info.model = json?["resolvedDefault"] as? String
        info.pinned = (json?["modelConfig"] as? [String: Any])?["defaultSource"] as? String == "agent"
        info.fallbacks = (json?["fallbacks"] as? [String]) ?? []
        info.providers = (((json?["auth"] as? [String: Any])?["providers"] as? [[String: Any]]) ?? []).compactMap { $0["provider"] as? String }
        return info
    }

    /// The model in use and whether there is an OpenRouter account, without the rest of `status`.
    public func current() async -> (model: String?, connected: Bool) {
        guard let cli = locate() else { return (nil, false) }
        let info = await modelInfo(cli)
        return (info.model, info.providers.contains("openrouter"))
    }

    /// OpenRouter's free models right now, from its public list; nil when it cannot be read.
    public func freeModels() async -> [FreeModel]? {
        let kept = keptModels()
        if let kept, Date().timeIntervalSince(kept.at) < 3600 { return kept.models }
        do {
            let models = FreeModels.parse(try JSONSerialization.jsonObject(with: try await catalog()))
            if !models.isEmpty {
                keep(models)
                return models
            }
            log("cerebro: no free models in OpenRouter's list")
        } catch {
            log("cerebro: OpenRouter's list of models failed: \(error)")
        }
        return kept?.models
    }

    private func keptModels() -> (models: [FreeModel], at: Date)? {
        lock.lock(); defer { lock.unlock() }
        return offered
    }

    private func keep(_ models: [FreeModel]) {
        lock.lock(); offered = (models, Date()); lock.unlock()
    }

    /// Runs OpenClaw's official rootless installer (Node and OpenClaw in ~/.openclaw, no sudo).
    public func install(onLine: @escaping @Sendable (String) -> Void) async -> CerebroResult {
        guard claim() else { return CerebroResult(ok: false, message: "Ya hay una instalación en marcha.") }
        defer { release() }
        let line = "curl -fsSL --proto '=https' --tlsv1.2 \(Self.installScript) | bash"
        log("openclaw install: \(line)")
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = "/usr/bin:/bin:/usr/sbin:/sbin:" + (env["PATH"] ?? "")
        let result = await runProcess(URL(fileURLWithPath: "/bin/bash"), ["-c", line], environment: env, timeout: 20 * 60, onLine: onLine)
        log("openclaw install exited \(result.code)")
        guard result.code == 0 else { return CerebroResult(ok: false, message: failure("No se pudo instalar OpenClaw", result)) }
        guard locate() != nil else {
            return CerebroResult(ok: false, message: "OpenClaw se instaló, pero Mónica no lo encuentra. Reinicia Mónica.")
        }
        return CerebroResult(ok: true, message: "OpenClaw está instalado.")
    }

    /// The models a provider offers, once OpenClaw has its credentials.
    public func models(_ brainId: String) async -> [String] {
        guard let brain = Brains.find(brainId), !brain.provider.isEmpty, let cli = locate() else { return [] }
        let result = await cli.run(["models", "list", "--all", "--provider", brain.provider, "--json"], timeout: 60)
        return Brains.modelIds(Brains.parseJSONTail(result.stdout), provider: brain.provider)
    }

    /// Connects a brain and makes it OpenClaw's default model, or changes to another of its models.
    public func apply(brain brainId: String, key: String?, model: String?, acceptRisk: Bool, signInAgain: Bool = false,
                      onURL: (@Sendable (URL) -> Void)? = nil,
                      onLine: @escaping @Sendable (String) -> Void) async -> CerebroResult {
        guard let brain = Brains.find(brainId) else { return CerebroResult(ok: false, message: "Ese cerebro no existe.") }
        if brain.id == "openrouter-free", let model, Brains.forModel(model)?.id != brain.id {
            return CerebroResult(ok: false, message: "Ese modelo no es gratis.")
        }
        guard claim() else { return CerebroResult(ok: false, message: "Espera a que termine lo anterior.") }
        let token = CancelToken()
        track(token)
        defer {
            untrack(token)
            release()
        }
        let before = await status()
        guard before.found, let cli = locate() else { return CerebroResult(ok: false, message: "Primero hay que instalar OpenClaw.") }
        let hasCredentials = before.providers.contains(brain.provider)
        let cancelled = CerebroResult(ok: false, message: "Cancelado.")

        func step(_ label: String, _ args: [String], input: String? = nil, timeout: TimeInterval = 180) async -> CLIResult {
            onLine(label)
            log("cerebro: openclaw \(redact(args).joined(separator: " "))")
            return await cli.run(args, input: input, timeout: timeout, cancel: token,
                                 onLine: { if readable($0) { onLine($0) } })
        }
        func problem(_ title: String, _ r: CLIResult) -> String {
            Brains.serviceProblem(stdout: r.stdout, stderr: r.stderr) ?? failure(title, r)
        }

        // A first setup that stopped at the service (or a service removed since) leaves OpenClaw
        // configured with no Gateway to answer Mónica: install it before anything else.
        if before.configured, !before.running, !before.service {
            let r = await step("Instalando el servicio de OpenClaw (el Gateway)…", ["gateway", "install", "--json"], timeout: 5 * 60)
            guard r.code == 0 else {
                return token.isCancelled ? cancelled : CerebroResult(ok: false, message: problem("No se pudo instalar el Gateway de OpenClaw", r))
            }
        }

        if brain.access == .local {
            let r = await step("Conectando con Ollama…", Brains.ollamaArgs(model: model, firstTime: !before.configured), timeout: 15 * 60)
            guard r.code == 0 else {
                return token.isCancelled ? cancelled
                    : CerebroResult(ok: false, message: problem("No se pudo conectar con Ollama. ¿Está abierto y con algún modelo descargado?", r))
            }
            // Nothing leaves this Mac with Ollama: not even when it fails, through another brain's fallbacks.
            let cleared = await step("Quitando los modelos de reserva…", ["models", "fallbacks", "clear"])
            guard cleared.code == 0 else {
                return token.isCancelled ? cancelled : CerebroResult(ok: false, message: failure("No se pudieron quitar los modelos de reserva", cleared))
            }
            return await done(onLine)
        }

        if !before.configured, !acceptRisk {
            return CerebroResult(ok: false, message: "Para la primera configuración tienes que aceptar el aviso de seguridad.")
        }

        if !before.configured {
            let r = await step("Preparando OpenClaw por primera vez…", Brains.onboardArgs(installDaemon: true), timeout: 10 * 60)
            guard r.code == 0 else { return token.isCancelled ? cancelled : CerebroResult(ok: false, message: problem("No se pudo preparar OpenClaw", r)) }
        }

        if brain.id == "openrouter-free" {
            func signIn() async -> CerebroResult? {
                onLine("Abriendo OpenRouter en el navegador…")
                let open = openURL
                let key: String
                do {
                    key = try await OpenRouterSignIn.signIn(openURL: { url in onURL?(url); open(url) }, exchange: exchange, cancel: token)
                } catch {
                    return CerebroResult(ok: false, message: (error as? SignInError)?.message ?? "No se pudo entrar en OpenRouter: \(error)")
                }
                onLine("Sesión iniciada en OpenRouter.")
                let saved = await step("Guardando el acceso en OpenClaw…", ["models", "auth", "paste-api-key", "--provider", "openrouter"], input: key + "\n")
                return saved.code == 0 ? nil : CerebroResult(ok: false, message: failure("No se pudo guardar el acceso", saved))
            }
            let fresh = !hasCredentials || signInAgain
            if fresh, let denied = await signIn() { return denied }
            let offered = await freeModels()
            let choices = FreeModels.choices(offered).main.map(\.id)
            let wanted = model.map { [$0] } ?? choices
            let silent = model.map { "\(FreeModels.name(of: $0, offered: offered)) no contesta ahora mismo. Prueba otro modelo, o este más tarde." }
                ?? "Ningún modelo gratis de OpenRouter contesta ahora mismo. Prueba dentro de un rato."
            var found = await firstAnswering(wanted, silent: silent, cli: cli, cancel: token, onLine: onLine)
            if found.problem == .unauthorized, !fresh, !token.isCancelled {
                // The saved access no longer works (revoked, or the account is gone): sign in again.
                if let denied = await signIn() { return denied }
                found = await firstAnswering(wanted, silent: silent, cli: cli, cancel: token, onLine: onLine)
            }
            guard let chosen = found.model else { return token.isCancelled ? cancelled : CerebroResult(ok: false, message: found.message) }
            let set = await step("Eligiendo \(chosen)…", ["models", "set", chosen])
            guard set.code == 0 else { return token.isCancelled ? cancelled : CerebroResult(ok: false, message: failure("No se pudo elegir \(chosen)", set)) }
            // Free models come and go during the day, so there are spares. A list of free ones stays as it
            // is; any other goes, because it could hold a paid one.
            let spares = before.fallbacks
            if spares.contains(where: { $0 != chosen }), spares.allSatisfy({ Brains.forModel($0)?.id == brain.id }) {
                return await done(onLine)
            }
            let cleared = await step("Preparando los modelos de reserva…", ["models", "fallbacks", "clear"])
            guard cleared.code == 0 else {
                return token.isCancelled ? cancelled : CerebroResult(ok: false, message: failure("No se pudieron preparar los modelos de reserva", cleared))
            }
            let next = choices.first { $0 != chosen && $0 != Brains.openRouterFree }
            for spare in [next, Brains.openRouterFree].compactMap({ $0 }) where spare != chosen {
                _ = await step("De reserva: \(spare)", ["models", "fallbacks", "add", spare])
            }
            return await done(onLine)
        }

        // A brain with a key: Groq or Gemini.
        let k = key?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if !k.isEmpty {
            let r = await step("Guardando la clave…", ["models", "auth", "paste-api-key", "--provider", brain.provider], input: k + "\n")
            guard r.code == 0 else { return CerebroResult(ok: false, message: failure("No se pudo guardar la clave", r)) }
        } else if !hasCredentials {
            return CerebroResult(ok: false, message: "Pega la clave del proveedor.")
        }

        let offered = await models(brain.id)
        guard let chosen = model ?? Brains.pickModel(brain, offered: offered) ?? brain.suggested.first else {
            return CerebroResult(ok: false, message: "El proveedor no ofrece ningún modelo. Revisa la clave o la cuenta.")
        }
        let r = await step("Eligiendo \(chosen)…", ["models", "set", chosen])
        guard r.code == 0 else { return CerebroResult(ok: false, message: failure("No se pudo elegir \(chosen)", r)) }
        return await done(onLine)
    }

    /// The first of these models that answers, with one short question to each; else why none did.
    private func firstAnswering(_ models: [String], silent: String, cli: OpenClawCLI, cancel: CancelToken,
                                onLine: @Sendable (String) -> Void) async -> (model: String?, message: String, problem: Brains.AccountProblem?) {
        var message = silent
        var problem: Brains.AccountProblem?
        for model in models where !cancel.isCancelled {
            onLine("Probando \(model)…")
            let r = await cli.run(Brains.tryModelArgs(model), timeout: 60, cancel: cancel)
            if r.code == 0 { return (model, "", nil) }
            problem = Brains.accountProblem(stdout: r.stdout, stderr: r.stderr)
            log("cerebro: \(model) did not answer: \(failure("infer", r))")
            // The account itself is refused: the other models would say the same.
            if problem == .unauthorized { return (nil, "OpenRouter no reconoce la cuenta. Vuelve a entrar con OpenRouter.", problem) }
            if problem == .limit {
                message = "OpenRouter no acepta más preguntas gratis por ahora. El cupo gratis es de 50 peticiones al día; prueba más tarde."
                break
            }
        }
        return (nil, message, problem)
    }

    /// The shell line for OpenClaw's full setup assistant, to run in Terminal.
    public func terminalLine() -> String? {
        locate().map { shellLine([$0.executable.path] + $0.prefix + ["onboard"]) }
    }

    private func done(_ onLine: @Sendable (String) -> Void) async -> CerebroResult {
        var after = await status()
        if after.pinned, let cli = locate() {
            // The model just chosen is OpenClaw's default, and Mónica's agent has another one that wins.
            onLine("Quitando el modelo que tenía fijado el agente de Mónica…")
            let unset = ["config", "unset", "agents.entries.\(agent).model"]
            let was = after.model ?? "-"
            log("cerebro: openclaw \(unset.joined(separator: " ")) (was \(was))")
            let r = await cli.run(unset, timeout: 60)
            guard r.code == 0 else {
                return CerebroResult(ok: false, message: failure("El agente de Mónica sigue usando \(was)", r), status: after)
            }
            after = await status()
        }
        // A Gateway installed a moment ago takes a few seconds to answer.
        for _ in 0..<3 where after.configured && !after.running {
            try? await Task.sleep(for: gatewayWait)
            after = await status()
        }
        onLine(after.model.map { "Modelo: \($0)" } ?? "Sin modelo")
        guard let model = after.model else {
            return CerebroResult(ok: false, message: "OpenClaw no tiene modelo después de configurarlo.", status: after)
        }
        guard after.running else {
            return CerebroResult(ok: false, message: "Mónica usará \(model), pero el Gateway de OpenClaw no responde y no podrá contestarte. "
                + "Comprueba con openclaw gateway status.", status: after)
        }
        let message = after.ready ? "Listo. Mónica piensa con \(model)."
            : "Mónica usará \(model), pero OpenClaw no ha podido comprobar el acceso todavía."
        return CerebroResult(ok: true, message: message, status: after)
    }

    private func track(_ token: CancelToken) {
        lock.lock(); current = token; lock.unlock()
    }

    private func untrack(_ token: CancelToken) {
        lock.lock(); if current === token { current = nil }; lock.unlock()
    }

    private func claim() -> Bool {
        lock.lock(); defer { lock.unlock() }
        if busy { return false }
        busy = true
        return true
    }

    private func release() {
        lock.lock(); busy = false; lock.unlock()
    }
}

/// One line of a POSIX shell command.
public func shellLine(_ parts: [String]) -> String {
    let safe = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_@%+=:,./-")
    return parts.map { p in
        p.unicodeScalars.allSatisfy(safe.contains) && !p.isEmpty ? p : "'" + p.replacingOccurrences(of: "'", with: "'\\''") + "'"
    }.joined(separator: " ")
}

/// JSON fragments, which OpenClaw prints as command summaries; real messages like "[openclaw] …" are kept.
func isJSONish(_ line: String) -> Bool {
    line.range(of: #"^([{}"]|\[\s*$|\]\s*,?$|\[\s*[{"])"#, options: .regularExpression) != nil
}

/// Progress lines worth showing: not the JSON summaries or OpenClaw's internal diagnostics.
func readable(_ line: String) -> Bool {
    !line.isEmpty && !isJSONish(line) && !line.lowercased().contains("sqlite")
}

func redact(_ args: [String]) -> [String] {
    args.enumerated().map { i, a in
        i > 0 && args[i - 1].hasPrefix("--") && ["key", "token", "password"].contains(where: { args[i - 1].lowercased().hasSuffix($0) }) ? "***" : a
    }
}

/// A short, readable reason from a failed command: OpenClaw's "Reason:" line, else its last lines.
func failure(_ title: String, _ result: CLIResult) -> String {
    let lines = (result.stderr + "\n" + result.stdout).components(separatedBy: "\n")
        .map { $0.replacingOccurrences(of: "\u{1B}\\[[0-9;]*m", with: "", options: .regularExpression).trimmingCharacters(in: .whitespaces) }
        .filter { readable($0) }
        .map { $0.replacingOccurrences(of: #"^\[openclaw\]\s*"#, with: "", options: .regularExpression) }
    if let reason = lines.first(where: { $0.hasPrefix("Reason:") }) {
        return "\(title): \(reason.dropFirst("Reason:".count).trimmingCharacters(in: .whitespaces))"
    }
    let tail = lines.filter { !$0.hasPrefix("Debug:") && !$0.hasPrefix("Try:") && !$0.hasPrefix("Help:") }.suffix(3)
    return tail.isEmpty ? "\(title)." : "\(title): \(tail.joined(separator: " · "))"
}
