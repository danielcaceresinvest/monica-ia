import CryptoKit
import Foundation

/// Updates from GitHub Releases: Mónica asks GitHub for the latest published version, downloads the
/// .dmg of a newer one, checks it against the release's SHA256SUMS.txt and swaps the app for the new
/// one. Mirrors windows/src/main/updates.ts.
/// Why an update could not be checked or installed, in words for the user.
public struct UpdateError: Error, Sendable {
    public let message: String
    public init(message: String) { self.message = message }
}

public enum Updates {
    public static let repo = "danielcaceresinvest/monica-ia"
    public static let latestAPI = URL(string: "https://api.github.com/repos/\(repo)/releases/latest")!
    public static let releasesPage = URL(string: "https://github.com/\(repo)/releases/latest")!
    /// Only files of this repository's releases are downloaded.
    public static let assetPrefix = "https://github.com/\(repo)/releases/download/"

    public struct Asset: Equatable, Sendable {
        public let name: String
        public let url: URL
        public let size: Int
    }

    public struct Release: Equatable, Sendable {
        /// `0.3.0`, without the `v`.
        public let version: String
        public let tag: String
        public let name: String
        /// The release notes, as written on GitHub (Markdown).
        public let notes: String
        public let page: URL
        public let assets: [Asset]
    }

    /// `v1.2.3` or `1.2.3` as numbers; pre-releases and anything else are nil.
    public static func parseVersion(_ text: String) -> [Int]? {
        let t = text.trimmingCharacters(in: .whitespaces)
        guard t.range(of: #"^v?\d+\.\d+\.\d+$"#, options: .regularExpression) != nil else { return nil }
        return (t.hasPrefix("v") ? String(t.dropFirst()) : t).split(separator: ".").compactMap { Int($0) }
    }

    public static func isNewer(_ latest: String, than current: String) -> Bool {
        guard let a = parseVersion(latest), let b = parseVersion(current) else { return false }
        return a.lexicographicallyPrecedes(b) == false && a != b
    }

    /// A release from GitHub's `releases/latest` answer; nil for drafts, pre-releases or odd tags.
    public static func release(fromJSON data: Data, assetPrefix: String = assetPrefix) -> Release? {
        guard let r = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let tag = r["tag_name"] as? String, parseVersion(tag) != nil,
              r["draft"] as? Bool != true, r["prerelease"] as? Bool != true
        else { return nil }
        let html = (r["html_url"] as? String).flatMap { $0.hasPrefix("https://github.com/\(repo)/") ? URL(string: $0) : nil }
        let assets: [Asset] = ((r["assets"] as? [[String: Any]]) ?? []).compactMap { a in
            guard let name = a["name"] as? String, let link = a["browser_download_url"] as? String,
                  link.hasPrefix(assetPrefix), let url = URL(string: link) else { return nil }
            return Asset(name: name, url: url, size: a["size"] as? Int ?? 0)
        }
        return Release(version: tag.hasPrefix("v") ? String(tag.dropFirst()) : tag, tag: tag,
                       name: (r["name"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? tag,
                       notes: r["body"] as? String ?? "", page: html ?? releasesPage, assets: assets)
    }

    /// The Mac's .dmg among the release's files.
    public static func dmg(in release: Release) -> Asset? {
        release.assets.first { $0.name.range(of: #"^Monica-.+\.dmg$"#, options: .regularExpression) != nil }
    }

    /// The SHA256 of a file in a `shasum -a 256` listing.
    public static func sum(in listing: String, for name: String) -> String? {
        for line in listing.components(separatedBy: "\n") {
            let t = line.trimmingCharacters(in: .whitespaces)
            guard let m = t.range(of: #"^[0-9a-fA-F]{64}\s+\*?"#, options: .regularExpression) else { continue }
            if String(t[m.upperBound...]) == name { return String(t.prefix(64)).lowercased() }
        }
        return nil
    }

    /// The notes without Markdown noise, short enough for a small window.
    public static func plainNotes(_ markdown: String, maxLines: Int = 14) -> String {
        var lines: [String] = []
        for raw in markdown.replacingOccurrences(of: "\r", with: "").components(separatedBy: "\n") {
            var l = raw.replacingOccurrences(of: #"^#+\s*"#, with: "", options: .regularExpression)
            l = l.replacingOccurrences(of: #"\*\*(.+?)\*\*"#, with: "$1", options: .regularExpression)
            l = l.replacingOccurrences(of: #"`([^`]+)`"#, with: "$1", options: .regularExpression)
            l = l.replacingOccurrences(of: #"\[([^\]]+)\]\([^)]+\)"#, with: "$1", options: .regularExpression)
            l = l.replacingOccurrences(of: #"^\s*[-*]\s+"#, with: "• ", options: .regularExpression)
            l = l.replacingOccurrences(of: #"\s+$"#, with: "", options: .regularExpression)
            if l.isEmpty, lines.last?.isEmpty ?? true { continue }
            lines.append(l)
        }
        while lines.last?.isEmpty == true { lines.removeLast() }
        return lines.count > maxLines ? lines.prefix(maxLines).joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines) + "\n…"
            : lines.joined(separator: "\n")
    }

    /// Asks GitHub for the latest release. `api` and `session` are for tests.
    public static func fetchLatest(api: URL = latestAPI, assetPrefix: String = assetPrefix,
                                   session: URLSession = .shared) async throws -> Release? {
        var request = URLRequest(url: api, timeoutInterval: 20)
        request.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        request.setValue("Monica-Updater", forHTTPHeaderField: "User-Agent")
        let (data, response) = try await session.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 404 { return nil }
        guard (200..<300).contains(status) else { throw UpdateError(message: "GitHub respondió \(status)") }
        return release(fromJSON: data, assetPrefix: assetPrefix)
    }

    /// Downloads to `folder`, reporting progress from 0 to 1, and returns the file and its SHA256.
    public static func download(_ asset: Asset, to folder: URL, session: URLSession = .shared,
                                progress: @escaping @Sendable (Double) -> Void) async throws -> (file: URL, sha256: String) {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let file = folder.appendingPathComponent(asset.name)
        let partial = folder.appendingPathComponent(asset.name + ".part")
        try? FileManager.default.removeItem(at: partial)
        FileManager.default.createFile(atPath: partial.path, contents: nil)
        let out = try FileHandle(forWritingTo: partial)
        var request = URLRequest(url: asset.url)
        request.setValue("Monica-Updater", forHTTPHeaderField: "User-Agent")
        var digest = ""
        do {
            let (bytes, response) = try await session.bytes(for: request)
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            guard (200..<300).contains(status) else { throw UpdateError(message: "la descarga respondió \(status)") }
            let total = response.expectedContentLength > 0 ? Int(response.expectedContentLength) : asset.size
            var hasher = SHA256()
            var buffer = Data()
            buffer.reserveCapacity(1 << 16)
            var received = 0, reported = 0.0
            for try await byte in bytes {
                buffer.append(byte)
                if buffer.count >= 1 << 16 {
                    hasher.update(data: buffer)
                    try out.write(contentsOf: buffer)
                    received += buffer.count
                    buffer.removeAll(keepingCapacity: true)
                    if total > 0 {
                        let p = min(1, Double(received) / Double(total))
                        if p - reported >= 0.01 { reported = p; progress(p) }
                    }
                }
            }
            hasher.update(data: buffer)
            try out.write(contentsOf: buffer)
            try out.close()
            digest = hasher.finalize().map { String(format: "%02x", $0) }.joined()
        } catch {
            try? out.close()
            try? FileManager.default.removeItem(at: partial)
            throw error
        }
        try? FileManager.default.removeItem(at: file)
        try FileManager.default.moveItem(at: partial, to: file)
        progress(1)
        return (file, digest)
    }

    /// The shell script that gives the app its new name once Mónica has quit, then opens it with `arguments`.
    public static func renameScript(pid: Int32, from: String, to: String, arguments: [String] = []) -> String {
        """
        while kill -0 \(pid) 2>/dev/null; do sleep 0.2; done
        [ -e \(quoted(to)) ] || mv \(quoted(from)) \(quoted(to))
        open \(quoted(to))\(arguments.isEmpty ? "" : " --args " + arguments.map(quoted).joined(separator: " "))
        """
    }

    private static func quoted(_ s: String) -> String { "'" + s.replacingOccurrences(of: "'", with: "'\\''") + "'" }

    /// The shell script that swaps the app once Mónica has quit, then opens the new one.
    public static func swapScript(pid: Int32, staged: String, app: String) -> String {
        """
        while kill -0 \(pid) 2>/dev/null; do sleep 0.2; done
        rm -rf \(quoted(app)) && mv \(quoted(staged)) \(quoted(app)) && xattr -dr com.apple.quarantine \(quoted(app)) 2>/dev/null
        open \(quoted(app))
        """
    }
}
