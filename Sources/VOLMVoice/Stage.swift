import AppKit
import SwiftUI
import VOLMVoiceCore

/// "Modo clase": the conversation in a big window for a projector, so a room can read along.
struct StageView: View {
    @ObservedObject var vm: IslandViewModel
    let light: LightModel
    let onTap: () -> Void
    let onAnswer: (Bool) -> Void

    var body: some View {
        GeometryReader { geo in
            let unit = min(geo.size.width / 16, geo.size.height / 9)
            let column = min(geo.size.width * 0.84, unit * 13)
            // Nothing said yet: the invitation to talk is all there is, so it takes the room.
            let alone = vm.subtitles.you.isEmpty && vm.subtitles.her.isEmpty && vm.subtitles.card == nil
            ZStack(alignment: .bottom) {
                // The whole lower part of the window lights up; a click on it talks.
                LightView(model: light)
                    .allowsHitTesting(false)
                    .overlay { Color.clear.contentShape(Rectangle()).onTapGesture(perform: onTap) }
                    .frame(height: geo.size.height * 0.58)
                VStack(spacing: unit * 0.32) {
                    if !vm.subtitles.you.isEmpty {
                        YourWords(words: vm.yourWords.words, listening: vm.state == .listening, size: unit * 0.32)
                            .frame(width: column)
                            .transition(.split)
                    }
                    if !vm.subtitles.her.isEmpty {
                        HerWords(words: vm.herWords.words, size: unit * 0.52, weight: .medium, lines: 5)
                            .frame(width: column)
                            .transition(.split)
                    }
                    if let card = vm.subtitles.card {
                        CardView(card: card, width: min(column, unit * 8), scale: max(1, unit / 42), onAnswer: onAnswer)
                            .transition(.focus)
                    }
                    StatusLine(subtitles: vm.subtitles, state: vm.state, size: unit * (alone ? 0.46 : 0.22))
                }
                .multilineTextAlignment(.center)
                // A little above the middle, clear of the light.
                .padding(.bottom, unit * 1.5)
                .frame(width: geo.size.width, height: geo.size.height)
                .animation(IslandMetrics.settle, value: vm.subtitles.card)
                .animation(IslandMetrics.settle, value: vm.subtitles.you.isEmpty)
                .animation(IslandMetrics.settle, value: vm.subtitles.her.isEmpty)
            }
        }
        .background(Color(nsColor: Palette.ink))
    }
}

@MainActor
final class StageController: NSObject, NSWindowDelegate {
    private var window: NSWindow?
    private let make: () -> StageView
    var onClose: (() -> Void)?

    init(make: @escaping () -> StageView) {
        self.make = make
    }

    var isOpen: Bool { window != nil }

    func show() {
        if let window {
            window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            return
        }
        let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1120, height: 630),
                         styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        w.title = "Mónica"
        w.titlebarAppearsTransparent = true
        w.titleVisibility = .hidden
        w.isMovableByWindowBackground = true
        w.backgroundColor = Palette.ink
        w.appearance = NSAppearance(named: .darkAqua)
        w.collectionBehavior = [.fullScreenPrimary]
        w.isReleasedWhenClosed = false
        w.contentMinSize = NSSize(width: 480, height: 270)
        w.contentView = NSHostingView(rootView: make())
        w.delegate = self
        w.center()
        window = w
        w.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func close() {
        window?.close()
    }

    func windowWillClose(_ notification: Notification) {
        window = nil
        onClose?()
    }
}

/// Every preference, editable without touching `config.json`.
struct SettingsView: View {
    @ObservedObject var model: AppModel

    private func row<Content: View>(_ label: String, @ViewBuilder _ content: () -> Content) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(label).frame(width: 190, alignment: .trailing).foregroundStyle(.secondary)
            content()
        }
    }

    private func slider(_ label: String, _ value: Binding<Double>, _ range: ClosedRange<Double>, step: Double, unit: String) -> some View {
        row(label) {
            Slider(value: value, in: range, step: step)
            Text(String(format: step < 1 ? "%.2f%@" : "%.0f%@", value.wrappedValue, unit))
                .monospacedDigit()
                .frame(width: 52, alignment: .trailing)
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Escucha").font(.headline)
            row("Palabras de activación") {
                TextField("monica, oye monica", text: Binding(
                    get: { model.prefs.wakeWords.joined(separator: ", ") },
                    set: { text in
                        let words = text.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
                        if !words.isEmpty { model.prefs.wakeWords = words }
                    }))
            }
            slider("Pausa que cierra tu frase", $model.prefs.endOfUtteranceSilence, 0.8...3, step: 0.1, unit: " s")
            slider("Sigue escuchando", $model.prefs.followUpSeconds, 3...20, step: 1, unit: " s")
            slider("Si ella pregunta", $model.prefs.followUpQuestionSeconds, 5...30, step: 1, unit: " s")
            slider("Espera un «¿lo hago?»", $model.prefs.confirmSeconds, 8...40, step: 1, unit: " s")

            Divider()
            Text("Voz").font(.headline)
            row("Voz de Mónica") {
                Picker("", selection: $model.prefs.ownVoice) {
                    Text("Mónica").tag(true)
                    Text("Siri").tag(false)
                }
                .labelsHidden()
                .fixedSize()
                if let progress = model.voiceDownload {
                    Text("Descargando · \(Int(progress * 100)) %").foregroundStyle(.secondary).monospacedDigit()
                }
            }

            row("Personalidad") {
                Picker("", selection: $model.prefs.persona) {
                    Text("La de siempre").tag(Persona.normal)
                    Text("Paisa coqueta").tag(Persona.paisa)
                }
                .labelsHidden()
                .fixedSize()
            }
            row("") {
                Text("La paisa te habla de vos, con picardía, y te dice «papi». En modo clase, Mónica vuelve a ser la de siempre.")
                    .font(.callout)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }

            Divider()
            Text("Forma y luz").font(.headline)
            // Around the Dynamic Island of a MacBook Pro there is nothing to choose.
            if model.islandShapes.count > 1 {
                row("Mónica aparece en") {
                    Picker("", selection: Binding(get: { model.islandShape }, set: { model.prefs.shape = $0 })) {
                        ForEach(model.islandShapes, id: \.self) { Text($0 == .island ? "Isla dinámica" : "Notch dinámico").tag($0) }
                    }
                    .labelsHidden()
                    .fixedSize()
                }
            }
            slider("Calma", $model.prefs.viscosity, 0...1, step: 0.01, unit: "")
            slider("Oleaje", $model.prefs.turbulence, 0...1, step: 0.01, unit: "")
            slider("Reacción a la voz", $model.prefs.reaction, 0.3...2, step: 0.01, unit: "")
            row("Movimiento a cortes") { Toggle("", isOn: $model.prefs.cut).labelsHidden() }

            Divider()
            Text("OpenClaw").font(.headline)
            row("Cerebro") { Button("Elegir el modelo de Mónica…") { model.openCerebro() } }

            Divider()
            Text("Resumen de la mañana").font(.headline)
            row("Decirlo cada día") {
                Toggle("", isOn: $model.prefs.briefingEnabled).labelsHidden()
                Stepper(String(format: "%02d:%02d", model.prefs.briefingHour, model.prefs.briefingMinute),
                        onIncrement: { model.shiftBriefing(minutes: 15) }, onDecrement: { model.shiftBriefing(minutes: -15) })
                    .monospacedDigit()
                    .disabled(!model.prefs.briefingEnabled)
            }
            row("Qué le pido") {
                TextField("", text: $model.prefs.briefingPrompt, axis: .vertical).lineLimit(2...3)
            }

            Divider()
            Text("Actualizaciones").font(.headline)
            row("Buscar versiones nuevas") {
                Toggle("", isOn: $model.prefs.checkUpdates).labelsHidden()
                Button("Buscar ahora") { model.openUpdate(check: true) }
            }
        }
        .padding(22)
        .frame(width: 560)
    }
}

@MainActor
final class SettingsWindowController: NSObject, NSWindowDelegate {
    private var window: NSWindow?

    func show(model: AppModel) {
        if window == nil {
            let w = NSWindow(contentRect: .zero, styleMask: [.titled, .closable], backing: .buffered, defer: false)
            w.title = "Ajustes de VOLM Voice"
            w.isReleasedWhenClosed = false
            w.contentView = NSHostingView(rootView: SettingsView(model: model))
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
