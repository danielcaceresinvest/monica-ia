import Foundation

/// OpenClaw archives a conversation nobody uses for 30 days and then refuses every message sent to it.
/// Mónica always talks in the same one, so after a month without her she would never answer again:
/// this brings the conversation back, with its history, through the Gateway's own commands.
/// Mirrors windows/src/main/sessionRestore.ts.
public enum SessionRestore {
    /// Whether OpenClaw refused a message because the conversation is archived.
    public static func isArchived(_ reason: String) -> Bool {
        reason.range(of: #"\bis archived\b"#, options: [.regularExpression, .caseInsensitive]) != nil
    }

    /// Takes the session out of the archive. True when it can be used again.
    public static func run(_ cli: OpenClawCLI, key: String, log: @Sendable (String) -> Void) async -> Bool {
        let described = await call(cli, "sessions.describe", ["key": key])
        let session = (Brains.parseJSONTail(described.stdout) as? [String: Any])?["session"] as? [String: Any]
        guard described.code == 0, let id = session?["sessionId"] as? String else {
            log("session restore: cannot read \(key): \(lastLine(described))")
            return false
        }
        guard session?["archived"] as? Bool == true else { return true }
        // OpenClaw wants the id it just gave us, so that nobody restores a conversation that changed meanwhile.
        let patched = await call(cli, "sessions.patch", ["key": key, "archived": false, "expectedSessionId": id])
        guard patched.code == 0 else {
            log("session restore: \(key) failed: \(lastLine(patched))")
            return false
        }
        log("session restore: \(key) is back from the archive")
        return true
    }

    private static func call(_ cli: OpenClawCLI, _ method: String, _ params: [String: Any]) async -> CLIResult {
        let json = (try? JSONSerialization.data(withJSONObject: params, options: .sortedKeys)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        return await cli.run(["gateway", "call", method, "--params", json, "--json"], timeout: 30)
    }

    private static func lastLine(_ result: CLIResult) -> String {
        "\(result.stdout)\n\(result.stderr)".trimmingCharacters(in: .whitespacesAndNewlines).components(separatedBy: "\n").last ?? ""
    }
}
