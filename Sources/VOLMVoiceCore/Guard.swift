import Foundation

/// Puts Mónica's guard (the `guard` folder of the repository) in OpenClaw and keeps it up to date: the
/// plugin that stops every deletion until the person says yes. Without it, asking first is only
/// something the model has been told to do. Mirrors windows/src/main/guard.ts.
public enum Guard {
    static let id = "monica-guard"

    /// `off` is the person's own decision: they turned the plugin off in OpenClaw, and it stays so.
    public enum State: Equatable, Sendable { case on, off, failed, noOpenClaw }

    /// `source` is the folder with the plugin this version of the app carries; `session`, Mónica's
    /// conversation, the only one the guard looks after.
    public static func ensure(_ cli: OpenClawCLI, source: URL, session: String, log: @escaping @Sendable (String) -> Void) async -> State {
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
        let version = await loaded(cli)
        let sessions = (entry?["config"] as? [String: Any])?["sessions"] as? [String] ?? []
        let listens = sessions.contains(session)
        if version == wanted, listens { return .on }

        func step(_ args: [String]) async -> Bool {
            let result = await cli.run(args, timeout: 120)
            if result.code != 0 { log("guard: openclaw \(args[0]) \(args[1]) failed: \("\(result.stdout)\n\(result.stderr)".trimmingCharacters(in: .whitespacesAndNewlines).suffix(400))") }
            return result.code == 0
        }
        if version != wanted {
            // --force: it comes from this app and not from OpenClaw's catalogue, and it may be replacing an older one.
            guard await step(["plugins", "install", source.path, "--force", "--accept-capabilities"]) else { return .failed }
        }
        if !listens {
            // Until this is saved it protects every conversation, which is the safe way round.
            let list = (try? JSONSerialization.data(withJSONObject: [session], options: .withoutEscapingSlashes)).flatMap { String(data: $0, encoding: .utf8) } ?? "[]"
            guard await step(["config", "set", "plugins.entries.\(id).config.sessions", list, "--json"]) else { return .failed }
        }
        let after = await loaded(cli)
        guard after == wanted else {
            log("guard: installed, but OpenClaw does not load it (\(after ?? "nothing"))")
            return .failed
        }
        // The Gateway that is running loads it when it starts; --safe waits for whatever it is doing.
        guard await step(["gateway", "restart", "--safe"]) else { return .failed }
        log("guard: \(wanted) protects \(session)")
        return .on
    }

    /// The version OpenClaw loads, if it loads one.
    private static func loaded(_ cli: OpenClawCLI) async -> String? {
        let result = await cli.run(["plugins", "inspect", id, "--json"], timeout: 60)
        let plugin = (Brains.parseJSONTail(result.stdout) as? [String: Any])?["plugin"] as? [String: Any]
        return plugin?["status"] as? String == "loaded" ? plugin?["version"] as? String : nil
    }
}
