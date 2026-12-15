import AppKit
import SwiftUI
import VOLMVoiceCore

@main
struct VOLMVoiceApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @ObservedObject private var model = AppModel.shared

    var body: some Scene {
        MenuBarExtra {
            Text("Mónica: \(model.stateLabel)")
            if let version = model.updateAvailable {
                Button("Instalar Mónica \(version)…") { model.openUpdate(check: false) }
            }
            Divider()
            Button("Hablar con Mónica") { model.talkNow() }
            Button("Parar") { model.stopNow() }
            Divider()
            Toggle("Escuchar «Mónica»", isOn: $model.wakeEnabled)
            Toggle("Mantener ⌥ derecha para hablar", isOn: $model.pushToTalk)
            Toggle("Abrir al iniciar sesión", isOn: Binding(get: { model.launchAtLogin }, set: { model.setLaunchAtLogin($0) }))
            Divider()
            Toggle("Modo clase (pantalla grande)", isOn: Binding(get: { model.stageOpen }, set: { _ in model.toggleStage() }))
            Divider()
            Menu(model.modelMenu.label) {
                if model.modelMenu.connected {
                    ForEach(model.modelMenu.main) { modelChoice($0) }
                    if !model.modelMenu.more.isEmpty {
                        Divider()
                        Menu("Más modelos gratis") { ForEach(model.modelMenu.more) { modelChoice($0) } }
                    }
                } else {
                    Button("Entrar con OpenRouter para elegir…") { model.openCerebro() }
                }
            }
            .disabled(!model.modelMenu.known || model.modelMenu.switching != nil)
            Button("Reconectar con OpenClaw") { model.reconnect() }
            Button("Cerebro de Mónica…") { model.openCerebro() }
            Button("Ajustes…") { model.openSettings() }
            Button("Buscar actualizaciones…") { model.openUpdate(check: true) }
            Button("Ver registro") { model.openLog() }
            Divider()
            Button("Salir de VOLM Voice") { NSApp.terminate(nil) }
                .keyboardShortcut("q")
        } label: {
            Image(systemName: "waveform.circle")
        }
    }

    /// One model in the «Modelo» menu, ticked when it is the one in use.
    private func modelChoice(_ entry: ModelMenu.Entry) -> some View {
        Toggle(entry.label, isOn: Binding(get: { entry.checked }, set: { _ in model.chooseModel(entry.id) }))
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    func applicationDidFinishLaunching(_ notification: Notification) {
        MainActor.assumeIsolated { AppModel.shared.start() }
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        MainActor.assumeIsolated { urls.forEach { AppModel.shared.open($0) } }
    }

    func applicationWillTerminate(_ notification: Notification) {
        MainActor.assumeIsolated { AppModel.shared.shutdown() }
    }
}
