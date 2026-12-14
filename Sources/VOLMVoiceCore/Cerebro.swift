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
///
/// `holdStdin` keeps standard input open and empty until the program ends: a sign-in in a hidden
/// terminal (`script`) must never see an end of input, which it would pass on as Ctrl-D.
public func runProcess(_ executable: URL, _ arguments: [String], environment: [String: String], input: String? = nil,
                       holdStdin: Bool = false, timeout: TimeInterval = 120, cancel: CancelToken? = nil,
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
    process.standardInput = input == nil && !holdStdin ? FileHandle.nullDevice : inPipe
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
            if holdStdin { try? inPipe.fileHandleForWriting.close() }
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

    public func run(_ args: [String], input: String? = nil, extraEnvironment: [String: String] = [:], holdStdin: Bool = false,
                    timeout: TimeInterval = 120, cancel: CancelToken? = nil,
                    onLine: (@Sendable (String) -> Void)? = nil) async -> CLIResult {
        await runProcess(executable, prefix + args, environment: environment.merging(extraEnvironment) { _, new in new },
                         input: input, holdStdin: holdStdin, timeout: timeout, cancel: cancel, onLine: onLine)
    }

    /// Runs a sign-in that insists on a terminal, in a hidden one: `script` gives it a pseudo-terminal
    /// and Foundation's pipes (real pipes, unlike Node's) feed it an input that never ends.
    public func runInTerminal(_ args: [String], timeout: TimeInterval = 600, cancel: CancelToken? = nil,
                              onLine: (@Sendable (String) -> Void)? = nil) async -> CLIResult {
        await runProcess(URL(fileURLWithPath: "/usr/bin/script"), ["-q", "/dev/null", executable.path] + prefix + args,
                         environment: environment, holdStdin: true, timeout: timeout, cancel: cancel, onLine: onLine)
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
    private let locateClaude: @Sendable () -> OpenClawCLI?
    private let claudeInstaller: (URL, [String])
    private let lock = NSLock()
    private var busy = false
    private var current: CancelToken?

    /// How long to wait between checks for a Gateway that was just installed (tests use zero).
    private let gatewayWait: Duration

    /// `openURL` opens the OpenRouter sign-in in the browser; `exchange`, `locateClaude`,
    /// `claudeInstaller` and `gatewayWait` are for tests.
    public init(locate: @escaping @Sendable () -> OpenClawCLI?, log: @escaping @Sendable (String) -> Void = { _ in },
                openURL: @escaping @Sendable (URL) -> Void = { _ in }, exchange: OpenRouterSignIn.Exchange? = nil,
                locateClaude: (@Sendable () -> OpenClawCLI?)? = nil, claudeInstaller: (URL, [String])? = nil,
                gatewayWait: Duration = .seconds(3)) {
        self.locate = locate
        self.gatewayWait = gatewayWait
        self.log = log
        self.openURL = openURL
        self.exchange = exchange
        self.locateClaude = locateClaude ?? { ClaudeCode.locate(environment: OpenClawCLIEnvironment.current()) }
        self.claudeInstaller = claudeInstaller ?? (URL(fileURLWithPath: "/bin/bash"), ["-c", ClaudeCode.installLine])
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
        async let models = cli.run(["models", "status", "--json"], timeout: 30)
        let v = await version, g = await gateway, m = await models
        s.version = v.stdout.trimmingCharacters(in: .whitespacesAndNewlines).components(separatedBy: "\n").last?
            .replacingOccurrences(of: "OpenClaw ", with: "")
        let state = Brains.gatewayState(Brains.parseJSONTail(g.stdout))
        s.configured = state.configured
        s.running = state.running
        s.service = state.service
        let info = Brains.parseJSONTail(m.stdout) as? [String: Any]
        s.model = info?["resolvedDefault"] as? String
        s.providers = (((info?["auth"] as? [String: Any])?["providers"] as? [[String: Any]]) ?? []).compactMap { $0["provider"] as? String }
        s.brain = Brains.forModel(s.model, providers: s.providers)?.id
        if s.model != nil, s.configured {
            s.ready = await cli.run(["models", "status", "--check"], timeout: 60).code == 0
        }
        return s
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
        let ids = Brains.modelIds(Brains.parseJSONTail(result.stdout), provider: brain.provider)
        return brain.freeOnly ? ids.filter { $0.hasSuffix(":free") } : ids
    }

    /// Connects a brain and makes it OpenClaw's default model.
    public func apply(brain brainId: String, key: String?, model: String?, acceptRisk: Bool, signInAgain: Bool = false,
                      onURL: (@Sendable (URL) -> Void)? = nil,
                      onLine: @escaping @Sendable (String) -> Void) async -> CerebroResult {
        guard let brain = Brains.find(brainId) else { return CerebroResult(ok: false, message: "Ese cerebro no existe.") }
        guard claim() else { return CerebroResult(ok: false, message: "Espera a que termine lo anterior.") }
        let token = CancelToken()
        track(token)
        defer {
            untrack(token)
            release()
        }
        let before = await status()
        guard before.found, let cli = locate() else { return CerebroResult(ok: false, message: "Primero hay que instalar OpenClaw.") }
        let hasCredentials = before.providers.contains(brain.credentialName)
        let cancelled = CerebroResult(ok: false, message: "Cancelado.")

        func step(_ label: String, _ args: [String], input: String? = nil, timeout: TimeInterval = 180,
                  env: [String: String] = [:]) async -> CLIResult {
            onLine(label)
            log("cerebro: openclaw \(redact(args).joined(separator: " "))")
            return await cli.run(args, input: input, extraEnvironment: env, timeout: timeout, cancel: token,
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
            return await done(onLine)
        }

        if !before.configured, !acceptRisk {
            return CerebroResult(ok: false, message: "Para la primera configuración tienes que aceptar el aviso de seguridad.")
        }

        if brain.id == "claude-plan" {
            // Claude Code signs in first; then OpenClaw's onboarding takes the Claude plan, and does its
            // own first setup too when there is none.
            let claude = await claudeReady(onURL: onURL, onLine: onLine, cancel: token)
            guard claude.ok else { return token.isCancelled ? cancelled : CerebroResult(ok: false, message: claude.message) }
            let env = claude.dir.map { ["PATH": "\($0):\(cli.environment["PATH"] ?? "")"] } ?? [:]
            let r = await step("Conectando Claude con OpenClaw…", Brains.claudeArgs(firstTime: !before.configured), timeout: 10 * 60, env: env)
            guard r.code == 0 else { return token.isCancelled ? cancelled : CerebroResult(ok: false, message: problem("No se pudo conectar Claude", r)) }
            if let model {
                let set = await step("Eligiendo \(model)…", ["models", "set", model])
                guard set.code == 0 else { return CerebroResult(ok: false, message: failure("No se pudo elegir \(model)", set)) }
            }
            return await done(onLine)
        }

        if !before.configured {
            let r = await step("Preparando OpenClaw por primera vez…", Brains.onboardArgs(installDaemon: true), timeout: 10 * 60)
            guard r.code == 0 else { return token.isCancelled ? cancelled : CerebroResult(ok: false, message: problem("No se pudo preparar OpenClaw", r)) }
        }

        if brain.id == "openrouter-free", !hasCredentials || signInAgain {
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
            guard saved.code == 0 else { return CerebroResult(ok: false, message: failure("No se pudo guardar el acceso", saved)) }
        } else if brain.id == "chatgpt-plan", !hasCredentials || signInAgain {
            onLine("Abriendo ChatGPT en el navegador…")
            let r = await signInInTerminal(cli, brain.login, onURL: onURL, onLine: onLine, cancel: token)
            guard r.code == 0 else {
                return token.isCancelled ? cancelled : CerebroResult(ok: false, message: failure("No se pudo iniciar sesión en ChatGPT", r))
            }
            // --set-default already picked OpenAI's recommended model, unless the user chose one.
            if model == nil { return await done(onLine) }
        } else if brain.access == .key {
            let k = key?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            if !k.isEmpty {
                let r = await step("Guardando la clave…", ["models", "auth", "paste-api-key", "--provider", brain.provider], input: k + "\n")
                guard r.code == 0 else { return CerebroResult(ok: false, message: failure("No se pudo guardar la clave", r)) }
            } else if !hasCredentials {
                return CerebroResult(ok: false, message: "Pega la clave del proveedor.")
            }
        } else if !hasCredentials {
            return CerebroResult(ok: false, message: "Todavía no hay sesión iniciada. Pulsa «Iniciar sesión» y sigue los pasos de la terminal.")
        }

        if brain.freeOnly, model == nil {
            // OpenClaw tries the free models with real calls and keeps the best one that can use tools.
            let r = await step("Probando los modelos gratis…", ["models", "scan", "--json", "--no-input", "--yes", "--set-default"], timeout: 10 * 60)
            guard r.code == 0 else { return token.isCancelled ? cancelled : CerebroResult(ok: false, message: failure("Ningún modelo gratis respondió bien", r)) }
            return await done(onLine)
        }

        let offered = await models(brain.id)
        guard let chosen = model ?? Brains.pickModel(brain, offered: offered) ?? brain.suggested.first else {
            return CerebroResult(ok: false, message: "El proveedor no ofrece ningún modelo. Revisa la clave o la cuenta.")
        }
        let r = await step("Eligiendo \(chosen)…", ["models", "set", chosen])
        guard r.code == 0 else { return CerebroResult(ok: false, message: failure("No se pudo elegir \(chosen)", r)) }
        return await done(onLine)
    }

    /// Claude Code installed and signed in, installing it and opening the sign-in when needed.
    private func claudeReady(onURL: (@Sendable (URL) -> Void)?, onLine: @escaping @Sendable (String) -> Void,
                             cancel: CancelToken) async -> (ok: Bool, message: String, dir: String?) {
        var claude = locateClaude()
        if claude == nil {
            onLine("Instalando Claude Code, el programa oficial de Anthropic…")
            log("claude install: \(claudeInstaller.0.path) \(claudeInstaller.1.joined(separator: " "))")
            let r = await runProcess(claudeInstaller.0, claudeInstaller.1, environment: OpenClawCLIEnvironment.current(),
                                     timeout: 15 * 60, cancel: cancel, onLine: onLine)
            log("claude install exited \(r.code)")
            guard r.code == 0 else { return (false, failure("No se pudo instalar Claude Code", r), nil) }
            claude = locateClaude()
            guard claude != nil else { return (false, "Claude Code se instaló, pero Mónica no lo encuentra. Reinicia Mónica y vuelve a intentarlo.", nil) }
        }
        guard let claude else { return (false, "No se encuentra Claude Code.", nil) }
        let dir = claude.prefix.isEmpty ? claude.executable.deletingLastPathComponent().path : nil
        func signedIn() async -> Bool {
            ClaudeCode.signedIn(await claude.run(["auth", "status", "--json"], timeout: 30, cancel: cancel).stdout)
        }
        if await signedIn() { return (true, "", dir) }
        onLine("Abriendo Claude en el navegador…")
        let login = await signInInTerminal(claude, ["auth", "login", "--claudeai"], onURL: onURL, onLine: onLine, cancel: cancel)
        guard login.code == 0, await signedIn() else { return (false, failure("No se pudo iniciar sesión en Claude", login), nil) }
        onLine("Sesión iniciada en Claude.")
        return (true, "", dir)
    }

    /// A sign-in that wants a terminal, in a hidden one, with its output cleaned for the window.
    private func signInInTerminal(_ cli: OpenClawCLI, _ args: [String], onURL: (@Sendable (URL) -> Void)?,
                                  onLine: @escaping @Sendable (String) -> Void, cancel: CancelToken) async -> CLIResult {
        log("cerebro: sign-in \(cli.label) \(args.joined(separator: " "))")
        final class Last: @unchecked Sendable { var line = "" }
        let last = Last()
        let r = await cli.runInTerminal(args, cancel: cancel, onLine: { raw in
            for line in terminalLines(raw) {
                if let url = urlIn(line) { onURL?(url) }
                if line != last.line, readable(line) { onLine(line) }
                last.line = line
            }
        })
        log("cerebro: sign-in exited \(r.code)")
        return CLIResult(code: r.code, stdout: terminalLines(r.stdout).joined(separator: "\n"), stderr: terminalLines(r.stderr).joined(separator: "\n"))
    }

    /// The shell line for OpenClaw's sign-in (subscriptions) or its full setup assistant, to run in Terminal.
    public func terminalLine(brain: String?, wizard: Bool) -> String? {
        guard let cli = locate() else { return nil }
        let args = wizard ? ["onboard"] : (Brains.find(brain ?? "")?.login ?? ["models", "auth", "add"])
        return shellLine([cli.executable.path] + cli.prefix + args)
    }

    private func done(_ onLine: @Sendable (String) -> Void) async -> CerebroResult {
        var after = await status()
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

/// The environment for OpenClaw and Claude Code: apps started from the Finder get a short PATH, and
/// both need to find node, and OpenClaw to find claude.
public enum OpenClawCLIEnvironment {
    public static func current() -> [String: String] {
        var env = ProcessInfo.processInfo.environment
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        env["PATH"] = "\(home)/.local/bin:\(home)/.openclaw/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:" + (env["PATH"] ?? "")
        return env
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
