import AppKit
import SwiftUI
import VOLMVoiceCore

/// Newer versions from GitHub Releases: checks, downloads the .dmg, checks its SHA256 and swaps the
/// app for the new one. A build from ./build.sh (signed with the local certificate) is never swapped:
/// it opens the .dmg instead, so a developer's own build stays theirs.
@MainActor
final class UpdaterModel: ObservableObject {
    enum State: Equatable {
        case idle, checking
        case current(String)
        case available(Updates.Release)
        case downloading(Updates.Release, Double)
        case installing(Updates.Release, String)
        case failed(String, Updates.Release?)
    }

    @Published private(set) var state: State = .idle
    /// The version the user put off with «Más tarde»: no more windows about it until Mónica restarts.
    private(set) var postponed: String?

    // To try updates out: VOLM_VERSION and VOLM_UPDATE_API stand in for the app's version and GitHub,
    // and VOLM_UPDATE_DRY_RUN=1 downloads and checks the .dmg without swapping anything.
    private let env = ProcessInfo.processInfo.environment
    let current: String
    private let api: URL
    private let assetPrefix: String
    /// Set by `./build.sh --dmg`: only release builds swap themselves.
    let releaseBuild = Bundle.main.object(forInfoDictionaryKey: "VOLMReleaseBuild") as? Bool == true
    private var task: Task<Void, Never>?

    init() {
        current = env["VOLM_VERSION"] ?? Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0.0.0"
        if let custom = env["VOLM_UPDATE_API"].flatMap(URL.init(string:)) {
            api = custom
            assetPrefix = "\(custom.scheme ?? "http")://\(custom.host ?? "127.0.0.1")\(custom.port.map { ":\($0)" } ?? "")/"
        } else {
            api = Updates.latestAPI
            assetPrefix = Updates.assetPrefix
        }
    }

    /// Whether this copy looks for updates on its own.
    var automatic: Bool { releaseBuild || env["VOLM_UPDATE_API"] != nil }

    var release: Updates.Release? {
        switch state {
        case .available(let r), .downloading(let r, _), .installing(let r, _): return r
        case .failed(_, let r): return r
        default: return nil
        }
    }

    /// The newer release, or nil when this is the latest (or GitHub cannot be reached).
    @discardableResult
    func check() async -> Updates.Release? {
        if case .downloading = state { return nil }
        if case .installing = state { return nil }
        state = .checking
        do {
            guard let latest = try await Updates.fetchLatest(api: api, assetPrefix: assetPrefix),
                  Updates.isNewer(latest.version, than: current) else {
                Log.write("updates: \(current) is the latest")
                state = .current(current)
                return nil
            }
            Log.write("updates: \(latest.version) available, running \(current)")
            state = .available(latest)
            return latest
        } catch {
            Log.write("updates: check failed: \(error)")
            state = .failed("No se pudo consultar GitHub. Comprueba la conexión a internet.", nil)
            return nil
        }
    }

    func postpone() { postponed = release?.version }

    func cancel() { task?.cancel() }

    func install() {
        guard let release, task == nil else { return }
        task = Task {
            await run(release)
            task = nil
        }
    }

    private func run(_ release: Updates.Release) async {
        guard let dmg = Updates.dmg(in: release), let sums = release.assets.first(where: { $0.name == "SHA256SUMS.txt" }) else {
            NSWorkspace.shared.open(release.page)
            state = .failed("Descarga la versión nueva desde la página que se ha abierto.", release)
            return
        }
        let folder = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/VOLM Voice/updates", isDirectory: true)
        // Only the latest download is kept.
        try? FileManager.default.removeItem(at: folder)
        do {
            state = .downloading(release, 0)
            var request = URLRequest(url: sums.url, timeoutInterval: 30)
            request.setValue("Monica-Updater", forHTTPHeaderField: "User-Agent")
            let listing = String(decoding: try await URLSession.shared.data(for: request).0, as: UTF8.self)
            guard let expected = Updates.sum(in: listing, for: dmg.name) else {
                throw UpdateError(message: "la versión no trae la suma de comprobación del .dmg")
            }
            let (file, sha256) = try await Updates.download(dmg, to: folder) { p in
                Task { @MainActor [weak self] in
                    if case .downloading = self?.state { self?.state = .downloading(release, p) }
                }
            }
            guard sha256 == expected else {
                try? FileManager.default.removeItem(at: file)
                throw UpdateError(message: "el archivo descargado no coincide con su suma de comprobación")
            }
            Log.write("updates: downloaded \(file.path), sha256 ok")
            try Task.checkCancellation()
            try await swap(file, release: release)
        } catch is CancellationError {
            Log.write("updates: cancelled")
            state = .available(release)
        } catch let error as URLError where error.code == .cancelled {
            Log.write("updates: cancelled")
            state = .available(release)
        } catch {
            Log.write("updates: failed: \(error)")
            let reason = (error as? UpdateError)?.message ?? error.localizedDescription
            state = .failed("No se pudo actualizar: \(reason).", release)
        }
    }

    /// Mounts the .dmg, copies the new app next to this one and swaps them once Mónica has quit.
    private func swap(_ dmg: URL, release: Updates.Release) async throws {
        let app = Bundle.main.bundleURL
        let parent = app.deletingLastPathComponent()
        if env["VOLM_UPDATE_DRY_RUN"] == "1" {
            Log.write("updates: dry run, would swap \(app.path)")
            state = .installing(release, "Ensayo: la versión nueva está descargada y comprobada; no se instala.")
            return
        }
        guard releaseBuild, app.pathExtension == "app", FileManager.default.isWritableFile(atPath: parent.path) else {
            NSWorkspace.shared.open(dmg)
            state = .failed("Se ha abierto el .dmg: arrastra VOLM Voice a Aplicaciones para cambiar la versión.", release)
            return
        }
        state = .installing(release, "Instalando. Mónica se cerrará y volverá a abrirse.")
        let mount = FileManager.default.temporaryDirectory.appendingPathComponent("volm-update-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: mount, withIntermediateDirectories: true)
        let env = ProcessInfo.processInfo.environment
        func tool(_ path: String, _ args: [String]) async throws {
            let r = await runProcess(URL(fileURLWithPath: path), args, environment: env, timeout: 300)
            guard r.code == 0 else { throw UpdateError(message: "\((path as NSString).lastPathComponent) falló: \(r.stderr.trimmingCharacters(in: .whitespacesAndNewlines))") }
        }
        try await tool("/usr/bin/hdiutil", ["attach", "-nobrowse", "-readonly", "-noautoopen", "-mountpoint", mount.path, dmg.path])
        let staged = parent.appendingPathComponent(".\(app.deletingPathExtension().lastPathComponent).update.app")
        do {
            let inside = try FileManager.default.contentsOfDirectory(atPath: mount.path).first { $0.hasSuffix(".app") }
            guard let inside else { throw UpdateError(message: "el .dmg no trae la app") }
            try? FileManager.default.removeItem(at: staged)
            try await tool("/usr/bin/ditto", [mount.appendingPathComponent(inside).path, staged.path])
            try await tool("/usr/bin/codesign", ["--verify", "--deep", staged.path])
        } catch {
            try? await tool("/usr/bin/hdiutil", ["detach", mount.path, "-quiet"])
            try? FileManager.default.removeItem(at: staged)
            throw error
        }
        try? await tool("/usr/bin/hdiutil", ["detach", mount.path, "-quiet"])
        let script = Updates.swapScript(pid: ProcessInfo.processInfo.processIdentifier, staged: staged.path, app: app.path)
        // nohup, so the script outlives Mónica, which quits right after.
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/usr/bin/nohup")
        p.arguments = ["/bin/sh", "-c", script]
        p.standardOutput = FileHandle.nullDevice
        p.standardError = FileHandle.nullDevice
        try p.run()
        Log.write("updates: swapping \(app.path) for \(release.version)")
        NSApp.terminate(nil)
    }
}

struct UpdateView: View {
    @ObservedObject var updater: UpdaterModel

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title).font(.title2.weight(.semibold))
            if let summary { Text(summary).foregroundStyle(.secondary) }
            if let release = updater.release {
                ScrollView {
                    Text(Updates.plainNotes(release.notes).isEmpty ? "Mira las novedades en GitHub." : Updates.plainNotes(release.notes))
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .textSelection(.enabled)
                }
                .frame(minHeight: 110, maxHeight: 200)
                .padding(10)
                .background(RoundedRectangle(cornerRadius: 8).fill(Color.secondary.opacity(0.08)))
            }
            if case .downloading(_, let p) = updater.state {
                ProgressView(value: p)
                Text("Descargando… \(Int(p * 100)) %")
            }
            if case .installing(_, let text) = updater.state { Text(text) }
            if case .failed(let text, _) = updater.state { Text(text).foregroundStyle(.red) }
            HStack {
                switch updater.state {
                case .available:
                    Button("Descargar e instalar") { updater.install() }.buttonStyle(.borderedProminent)
                    Button("Más tarde") { updater.postpone(); NSApp.keyWindow?.close() }
                case .downloading:
                    Button("Cancelar") { updater.cancel() }
                case .failed(_, let release):
                    if release != nil {
                        Button("Intentarlo otra vez") { updater.install() }.buttonStyle(.borderedProminent)
                        Button("Más tarde") { updater.postpone(); NSApp.keyWindow?.close() }
                    } else {
                        Button("Buscar de nuevo") { Task { await updater.check() } }
                    }
                case .current:
                    Button("Buscar de nuevo") { Task { await updater.check() } }
                default:
                    ProgressView().controlSize(.small)
                }
            }
            Divider()
            Button("Ver todas las versiones en GitHub") { NSWorkspace.shared.open(updater.release?.page ?? Updates.releasesPage) }
                .buttonStyle(.link)
        }
        .padding(22)
        .frame(width: 460)
    }

    private var title: String {
        switch updater.state {
        case .current: return "Mónica está al día"
        case .available(let r), .downloading(let r, _), .installing(let r, _): return "Mónica \(r.version) está disponible"
        case .failed(_, let r?): return "Mónica \(r.version) está disponible"
        default: return "Actualizar Mónica"
        }
    }

    private var summary: String? {
        switch updater.state {
        case .idle, .checking: return "Buscando la última versión…"
        case .current(let v): return "Tienes la última versión, la \(v)."
        case .available, .downloading, .installing: return "Tienes la \(updater.current). Novedades:"
        case .failed: return nil
        }
    }
}

@MainActor
final class UpdateWindowController: NSObject, NSWindowDelegate {
    private var window: NSWindow?
    let updater = UpdaterModel()

    func show() {
        if window == nil {
            let w = NSWindow(contentRect: .zero, styleMask: [.titled, .closable], backing: .buffered, defer: false)
            w.title = "Actualizar Mónica"
            w.isReleasedWhenClosed = false
            w.contentView = NSHostingView(rootView: UpdateView(updater: updater))
            w.delegate = self
            w.center()
            window = w
        }
        window?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func windowWillClose(_ notification: Notification) {
        window = nil
    }
}
