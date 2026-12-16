import AppKit
import ServiceManagement
import VOLMVoiceCore

/// Until 0.3.0 the app was called «VOLM Voice». Its settings, models, permissions and links keep that name
/// inside, so nothing is lost; here the app itself takes the new one.
@MainActor
enum OldName {
    private static let old = "VOLM Voice.app"
    private static let new = "Mónica.app"
    /// Passed on when she opened at login under the old name: macOS ties that to the app's place.
    private static let loginFlag = "--open-at-login"

    /// An update keeps the name of the file it replaces. True when she is about to open again with the new one.
    static func rename() -> Bool {
        if CommandLine.arguments.contains(loginFlag) { try? SMAppService.mainApp.register() }
        let app = Bundle.main.bundleURL, folder = app.deletingLastPathComponent(), renamed = folder.appendingPathComponent(new)
        guard app.lastPathComponent == old, Bundle.main.object(forInfoDictionaryKey: "VOLMReleaseBuild") as? Bool == true,
              FileManager.default.isWritableFile(atPath: folder.path), !FileManager.default.fileExists(atPath: renamed.path) else { return false }
        let login = SMAppService.mainApp.status == .enabled
        if login { try? SMAppService.mainApp.unregister() }
        let script = Process()
        script.executableURL = URL(fileURLWithPath: "/usr/bin/nohup")
        script.arguments = ["/bin/sh", "-c", Updates.renameScript(pid: ProcessInfo.processInfo.processIdentifier, from: app.path, to: renamed.path, arguments: login ? [loginFlag] : [])]
        script.standardOutput = FileHandle.nullDevice
        script.standardError = FileHandle.nullDevice
        guard (try? script.run()) != nil else { return false }
        Log.write("renaming \(app.path) to \(new)")
        NSApp.terminate(nil)
        return true
    }

    /// Somebody who drags the new app to Aplicaciones has both: the old one stops listening, and goes to the
    /// trash only if they say so.
    static func retire() {
        let app = Bundle.main.bundleURL, before = app.deletingLastPathComponent().appendingPathComponent(old)
        guard app.lastPathComponent != old, Bundle(url: before)?.bundleIdentifier == Bundle.main.bundleIdentifier else { return }
        for other in NSRunningApplication.runningApplications(withBundleIdentifier: Bundle.main.bundleIdentifier ?? "") where other.bundleURL?.path == before.path {
            other.terminate()
        }
        guard !UserDefaults.standard.bool(forKey: "keepOldApp") else { return }
        let alert = NSAlert()
        alert.messageText = "Mónica ya no se llama «VOLM Voice»"
        alert.informativeText = "La versión antigua sigue en Aplicaciones con ese nombre. Tus ajustes ya están en esta. ¿La muevo a la papelera?"
        let answer = Answer(alert: alert, app: before)
        for (title, action) in [("Mover a la papelera", #selector(Answer.trash)), ("Dejarla", #selector(Answer.keep))] {
            let button = alert.addButton(withTitle: title)
            button.target = answer
            button.action = action
            button.isEnabled = false
            // The window can take the keyboard: a Return typed for something else must not throw the app away.
            button.keyEquivalent = ""
        }
        // Not `runModal`: it would stop Mónica's timers until somebody answers, and a menu bar app opens it
        // behind the other windows.
        alert.layout()
        alert.window.level = .floating
        // It comes up while the person is doing something else: in the corner, and deaf for a moment, so that a
        // click meant for what was there does not answer it.
        if let room = (NSScreen.main ?? NSScreen.screens.first)?.visibleFrame {
            alert.window.setFrameTopLeftPoint(NSPoint(x: room.maxX - alert.window.frame.width - 16, y: room.maxY - 16))
        }
        alert.window.orderFrontRegardless()
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { alert.buttons.forEach { $0.isEnabled = true } }
        question = answer
    }

    private static var question: Answer?

    @MainActor
    private final class Answer: NSObject {
        let alert: NSAlert
        let app: URL

        init(alert: NSAlert, app: URL) {
            self.alert = alert
            self.app = app
        }

        @objc func trash() {
            NSWorkspace.shared.recycle([app]) { _, error in Log.write(error.map { "old app: \($0.localizedDescription)" } ?? "old app: in the trash") }
            close()
        }

        @objc func keep() {
            UserDefaults.standard.set(true, forKey: "keepOldApp")
            close()
        }

        private func close() {
            alert.window.close()
            question = nil
        }
    }
}
