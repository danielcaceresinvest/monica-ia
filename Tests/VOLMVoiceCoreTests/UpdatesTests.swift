import CryptoKit
import Foundation
import Testing
@testable import VOLMVoiceCore

/// Plays GitHub for a URLSession: each path answers with fixed bytes.
private final class FakeGitHub: URLProtocol, @unchecked Sendable {
    nonisolated(unsafe) static var routes: [String: (Int, Data)] = [:]

    override class func canInit(with request: URLRequest) -> Bool { request.url?.host == "fake.github" }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let (status, body) = Self.routes[request.url?.path ?? ""] ?? (404, Data())
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: "HTTP/1.1",
                                       headerFields: ["Content-Length": "\(body.count)"])!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: body)
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}

    static var session: URLSession {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [FakeGitHub.self]
        return URLSession(configuration: config)
    }
}

private func release(_ version: String, _ files: [String], base: String = Updates.assetPrefix) -> Data {
    let json: [String: Any] = [
        "tag_name": "v\(version)", "name": "Mónica \(version)", "draft": false, "prerelease": false,
        "html_url": "https://github.com/danielcaceresinvest/monica-ia/releases/tag/v\(version)",
        "body": "## Añadido\n\n- **Cerebro** sin `claves`.\n- Ver [detalles](https://x).\n",
        "assets": files.map { ["name": $0, "browser_download_url": "\(base)v\(version)/\($0)", "size": 10] },
    ]
    return try! JSONSerialization.data(withJSONObject: json)
}

@Suite(.serialized) struct UpdatesTests {
    @Test func comparesVersions() {
        #expect(Updates.parseVersion("v1.2.3") == [1, 2, 3])
        #expect(Updates.parseVersion("1.2.3-beta.1") == nil)
        #expect(Updates.isNewer("0.10.0", than: "0.9.9"))
        #expect(!Updates.isNewer("v0.2.0", than: "0.2.0"))
        #expect(!Updates.isNewer("0.1.9", than: "0.2.0"))
        #expect(!Updates.isNewer("1.0.0", than: "nonsense"))
    }

    @Test func readsAReleaseTrustingOnlyThisRepository() throws {
        var json = try JSONSerialization.jsonObject(with: release("0.3.0", ["Monica-0.3.0.dmg", "SHA256SUMS.txt"])) as! [String: Any]
        var assets = json["assets"] as! [[String: Any]]
        assets.append(["name": "evil.dmg", "browser_download_url": "https://example.com/evil.dmg"])
        json["assets"] = assets
        let r = Updates.release(fromJSON: try JSONSerialization.data(withJSONObject: json))!
        #expect(r.version == "0.3.0")
        #expect(r.assets.map(\.name) == ["Monica-0.3.0.dmg", "SHA256SUMS.txt"])
        #expect(Updates.dmg(in: r)?.name == "Monica-0.3.0.dmg")
        json["prerelease"] = true
        #expect(Updates.release(fromJSON: try JSONSerialization.data(withJSONObject: json)) == nil)
        json["prerelease"] = false
        json["html_url"] = "https://example.com"
        #expect(Updates.release(fromJSON: try JSONSerialization.data(withJSONObject: json))?.page == Updates.releasesPage)
    }

    @Test func readsSumsNotesAndTheSwapScript() {
        let sums = "\(String(repeating: "a", count: 64))  Monica-0.3.0.dmg\n\(String(repeating: "B", count: 64)) *other.exe\n"
        #expect(Updates.sum(in: sums, for: "Monica-0.3.0.dmg") == String(repeating: "a", count: 64))
        #expect(Updates.sum(in: sums, for: "other.exe") == String(repeating: "b", count: 64))
        #expect(Updates.sum(in: sums, for: "nope") == nil)
        #expect(Updates.plainNotes("## Añadido\n\n- **Cerebro** sin `claves`.\n- Ver [detalles](https://x).\n") == "Añadido\n\n• Cerebro sin claves.\n• Ver detalles.")
        let script = Updates.swapScript(pid: 42, staged: "/Applications/.Mónica.update.app", app: "/Applications/Mónica.app")
        #expect(script.contains("while kill -0 42"))
        #expect(script.contains("mv '/Applications/.Mónica.update.app' '/Applications/Mónica.app'"))
        #expect(script.hasSuffix("open '/Applications/Mónica.app'"))
    }

    @Test func givesTheAppItsNewName() {
        let script = Updates.renameScript(pid: 42, from: "/Applications/VOLM Voice.app", to: "/Applications/Mónica.app", arguments: ["--open-at-login"])
        #expect(script.contains("kill -0 42"))
        // Another one with the new name is left alone.
        #expect(script.contains("[ -e '/Applications/Mónica.app' ] || mv '/Applications/VOLM Voice.app' '/Applications/Mónica.app'"))
        #expect(script.hasSuffix("open '/Applications/Mónica.app' --args '--open-at-login'"))
    }

    @Test func findsANewerReleaseAndDownloadsIt() async throws {
        let dmg = Data(repeating: 9, count: 300_000)
        let base = "https://fake.github/d/"
        FakeGitHub.routes = [
            "/releases/latest": (200, release("0.3.0", ["Monica-0.3.0.dmg", "SHA256SUMS.txt"], base: base)),
            "/d/v0.3.0/Monica-0.3.0.dmg": (200, dmg),
        ]
        let r = try await Updates.fetchLatest(api: URL(string: "https://fake.github/releases/latest")!, assetPrefix: base, session: FakeGitHub.session)
        #expect(r?.version == "0.3.0")
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("volm-updates-\(UUID().uuidString)")
        final class Seen: @unchecked Sendable { var last = 0.0 }
        let seen = Seen()
        let (file, sha256) = try await Updates.download(Updates.dmg(in: r!)!, to: folder, session: FakeGitHub.session) { seen.last = $0 }
        #expect(try Data(contentsOf: file) == dmg)
        #expect(sha256 == SHA256.hash(data: dmg).map { String(format: "%02x", $0) }.joined())
        #expect(seen.last == 1)
        #expect(!FileManager.default.fileExists(atPath: file.path + ".part"))
        try? FileManager.default.removeItem(at: folder)
    }

    @Test func noReleaseYetIsNotAnError() async throws {
        FakeGitHub.routes = [:]
        #expect(try await Updates.fetchLatest(api: URL(string: "https://fake.github/releases/latest")!, session: FakeGitHub.session) == nil)
    }
}
