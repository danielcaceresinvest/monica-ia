import Foundation

/// Puts Mónica's guard (the `guard` folder of the repository) in OpenClaw and keeps it up to date: the
/// plugin that stops every deletion until the person says yes. Without it, asking first is only
/// something the model has been told to do. Mirrors windows/src/main/guard.ts.
public enum Guard {
    static let id = "monica-guard"

    /// `off` is the person's own decision: they turned the plugin off in OpenClaw, and it stays so.
    public enum State: Equatable, Sendable { case on, off, failed, noOpenClaw }

    /// `source` is the folder with the plugin this version of the app carries; `session`, Mónica's
    /// conversation, the only one the guard looks after. `patience` is how many seconds the Gateway has to
    /// come back with the guard in it: it first finishes what it is doing.
    public static func ensure(_ cli: OpenClawCLI, source: URL, session: String, patience: Double = 120, log: @escaping @Sendable (String) -> Void) async -> State {
        guard let package = try? JSONSerialization.jsonObject(with: Data(contentsOf: source.appendingPathComponent("package.json"))) as? [String: Any],
              let wanted = package["version"] as? String else {
            log("guard: this app does not carry it (\(source.path))")
            return .failed
        }
        let entry = Brains.parseJSONTail(await cli.run(["config", "get", "plugins.entries.\(id)", "--json"], timeout: 30).stdout) as? [String: Any]
        if entry?["enabled"] as? Bool == false {
            log("guard: turned off in OpenClaw; leaving it so")
            return .off
        }
        // The guard itself answers, from inside the Gateway that is running: the only proof that it is in force.
        func inForce() async -> Bool {
            let status = Brains.parseJSONTail(await cli.run(["gateway", "call", "\(id).status", "--json"], timeout: 30).stdout) as? [String: Any]
            return status?["version"] as? String == wanted && (status?["sessions"] as? [String] ?? []).contains(session)
        }
        if await inForce() { return .on }

        func step(_ args: [String]) async -> Bool {
            let result = await cli.run(args, timeout: 120)
            if result.code != 0 { log("guard: openclaw \(args[0]) \(args[1]) failed: \("\(result.stdout)\n\(result.stderr)".trimmingCharacters(in: .whitespacesAndNewlines).suffix(400))") }
            return result.code == 0
        }
        let found = Brains.parseJSONTail(await cli.run(["plugins", "inspect", id, "--json"], timeout: 60).stdout) as? [String: Any]
        let plugin = found?["plugin"] as? [String: Any]
        if plugin?["version"] as? String != wanted || plugin?["status"] as? String != "loaded" {
            // --force: it comes from this app and not from OpenClaw's catalogue, and it may be replacing an older one.
            guard await step(["plugins", "install", source.path, "--force", "--accept-capabilities"]) else { return .failed }
        }
        if !((entry?["config"] as? [String: Any])?["sessions"] as? [String] ?? []).contains(session) {
            // Until this is saved it protects every conversation, which is the safe way round.
            let list = (try? JSONSerialization.data(withJSONObject: [session], options: .withoutEscapingSlashes)).flatMap { String(data: $0, encoding: .utf8) } ?? "[]"
            guard await step(["config", "set", "plugins.entries.\(id).config.sessions", list, "--json"]) else { return .failed }
        }
        // A Gateway loads its plugins when it starts; --safe waits for whatever it is doing.
        log("guard: restarting the Gateway to put it in force")
        guard await step(["gateway", "restart", "--safe"]) else { return .failed }
        let until = Date(timeIntervalSinceNow: patience)
        while !(await inForce()) {
            guard Date() < until else {
                log("guard: installed, but the Gateway does not run it")
                return .failed
            }
            try? await Task.sleep(for: .seconds(min(3, patience / 4)))
        }
        log("guard: \(wanted) protects \(session)")
        return .on
    }
}
