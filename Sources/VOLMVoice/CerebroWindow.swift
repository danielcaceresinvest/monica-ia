import AppKit
import SwiftUI
import VOLMVoiceCore

/// The "Cerebro de Mónica" window: installs OpenClaw when it is missing and picks the model Mónica
/// thinks with, free or paid. The work is CerebroService's; this is its face.
@MainActor
final class CerebroViewModel: ObservableObject {
    @Published var status: CerebroStatus?
    @Published var selected: String?
    @Published var key = ""
    @Published var model = ""
    @Published var models: [String] = []
    @Published var acceptRisk = false
    @Published var working = false
    @Published var message = ""
    @Published var messageIsError = false
    @Published var log = ""

    let service = CerebroService(locate: { OpenClawBridge.cli() }, log: { Log.write($0) })
    var onBrainChanged: () -> Void = {}

    var brain: Brain? { selected.flatMap(Brains.find) }

    func load() {
        Task {
            let s = await service.status()
            status = s
            if selected == nil { selected = s.brain }
            await refreshModels()
        }
    }

    func select(_ id: String) {
        selected = id
        key = ""
        model = ""
        message = ""
        Task { await refreshModels() }
    }

    func refreshModels() async {
        models = []
        guard let brain, brain.id != "other", brain.access == .local || status?.providers.contains(brain.provider) == true else { return }
        let id = brain.id
        let list = await service.models(id)
        if selected == id { models = list }
    }

    func install() {
        run { service, line in await service.install(onLine: line) }
    }

    func apply() {
        guard let brain else { return }
        if status?.configured == false, brain.access != .local, !acceptRisk {
            say("Para la primera configuración tienes que aceptar el aviso.", error: true)
            return
        }
        let key = key, model = model.isEmpty ? nil : model, risk = acceptRisk || status?.configured == true
        say("Conectando \(brain.label)…", error: false)
        run { service, line in await service.apply(brain: brain.id, key: key, model: model, acceptRisk: risk, onLine: line) }
    }

    func openTerminal(wizard: Bool) {
        guard let line = service.terminalLine(brain: selected, wizard: wizard) else {
            say("Primero hay que instalar OpenClaw.", error: true)
            return
        }
        let escaped = line.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"")
        let script = "tell application \"Terminal\"\nactivate\ndo script \"\(escaped)\"\nend tell"
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/usr/bin/osascript")
        p.arguments = ["-e", script]
        do {
            try p.run()
            say(wizard ? "Sigue el asistente en la terminal." : "Inicia sesión en la terminal y vuelve aquí.", error: false)
        } catch {
            say("No se pudo abrir Terminal. Ejecuta tú: \(line)", error: true)
        }
    }

    func open(_ url: URL?) {
        if let url { NSWorkspace.shared.open(url) }
    }

    private func say(_ text: String, error: Bool) {
        message = text
        messageIsError = error
    }

    private func run(_ task: @escaping @Sendable (CerebroService, @escaping @Sendable (String) -> Void) async -> CerebroResult) {
        guard !working else { return }
        working = true
        log = ""
        let service = service
        let line: @Sendable (String) -> Void = { [weak self] text in
            Task { @MainActor in self?.log += text + "\n" }
        }
        Task {
            let result = await task(service, line)
            say(result.message, error: !result.ok)
            if result.ok { onBrainChanged() }
            if let after = result.status { status = after } else { status = await service.status() }
            working = false
            await refreshModels()
        }
    }
}

struct CerebroView: View {
    @ObservedObject var vm: CerebroViewModel

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Cerebro de Mónica").font(.title2.weight(.semibold))
                    Text("Mónica oye y habla en tu Mac. Para pensar usa un modelo de IA a través de OpenClaw: elige cuál.")
                        .foregroundStyle(.secondary)
                }
                statusBox
                if let status = vm.status {
                    if !status.found { installBox } else { brainList; detail }
                }
                if !vm.message.isEmpty {
                    Text(vm.message).foregroundStyle(vm.messageIsError ? Color.red : Color.green).textSelection(.enabled)
                }
                if !vm.log.isEmpty {
                    ScrollView {
                        Text(vm.log).font(.system(size: 11, design: .monospaced)).frame(maxWidth: .infinity, alignment: .leading)
                            .textSelection(.enabled)
                    }
                    .frame(maxHeight: 150)
                    .padding(8)
                    .background(RoundedRectangle(cornerRadius: 6).fill(Color.secondary.opacity(0.08)))
                }
                Divider()
                HStack(spacing: 16) {
                    if vm.status?.found == true { Button("Abrir el asistente completo de OpenClaw") { vm.openTerminal(wizard: true) }.buttonStyle(.link) }
                    Button("Comprobar de nuevo") { vm.load() }.buttonStyle(.link)
                }
            }
            .padding(22)
        }
        .frame(width: 560, height: 720)
        .disabled(vm.working)
        .onAppear { vm.load() }
    }

    private var statusBox: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let s = vm.status {
                if !s.found {
                    Text("OpenClaw no está instalado. Mónica lo necesita para pensar.")
                } else {
                    Text("**OpenClaw \(s.version ?? "")** · \(s.path ?? "")").lineLimit(1).truncationMode(.middle)
                    if !s.configured {
                        Text("Todavía sin configurar: elige un cerebro y Mónica lo prepara.")
                    } else if let model = s.model {
                        HStack(spacing: 6) {
                            Text("Ahora piensa con **\(model)**")
                            Text(s.ready ? "funciona" : "sin comprobar")
                                .font(.caption)
                                .padding(.horizontal, 6)
                                .overlay(Capsule().stroke(s.ready ? Color.green : Color.orange))
                                .foregroundStyle(s.ready ? Color.green : Color.orange)
                        }
                    } else {
                        Text("Todavía no tiene modelo.")
                    }
                    if s.configured && !s.running {
                        Text("El Gateway de OpenClaw no responde ahora mismo.").foregroundStyle(.secondary)
                    }
                }
            } else {
                HStack { ProgressView().controlSize(.small); Text("Comprobando OpenClaw…") }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(RoundedRectangle(cornerRadius: 8).fill(Color.secondary.opacity(0.08)))
    }

    private var installBox: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("INSTALAR OPENCLAW").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
            Text("Mónica usa el instalador oficial de OpenClaw. Descarga Node.js y OpenClaw (unos 150 MB) en ~/.openclaw, sin pedir contraseña de administrador. Tarda unos minutos.")
            Button("Instalar OpenClaw") { vm.install() }.buttonStyle(.borderedProminent)
        }
    }

    private var brainList: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach([Brain.Group.free, .paid], id: \.self) { group in
                Text(group == .free ? "GRATIS" : "DE PAGO").font(.caption.weight(.semibold)).foregroundStyle(.secondary).padding(.top, 6)
                ForEach(Brains.all.filter { $0.group == group }) { brain in
                    Button { vm.select(brain.id) } label: {
                        HStack {
                            Image(systemName: vm.selected == brain.id ? "largecircle.fill.circle" : "circle")
                                .foregroundStyle(vm.selected == brain.id ? Color.accentColor : Color.secondary)
                            Text(brain.label)
                            if vm.status?.brain == brain.id { Text("en uso").font(.caption).foregroundStyle(.green) }
                            Spacer()
                            Text(brain.cost).foregroundStyle(.secondary)
                        }
                        .contentShape(Rectangle())
                        .padding(.vertical, 7)
                        .padding(.horizontal, 10)
                        .background(RoundedRectangle(cornerRadius: 8).stroke(vm.selected == brain.id ? Color.accentColor : Color.secondary.opacity(0.25)))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    @ViewBuilder private var detail: some View {
        if let brain = vm.brain, let status = vm.status {
            VStack(alignment: .leading, spacing: 10) {
                Text(brain.label.uppercased()).font(.caption.weight(.semibold)).foregroundStyle(.secondary).padding(.top, 6)
                Text(brain.summary)
                Grid(alignment: .topLeading, horizontalSpacing: 18, verticalSpacing: 6) {
                    GridRow { fact("Coste", brain.cost); fact("Privacidad", brain.privacy) }
                    GridRow { fact("Velocidad", brain.speed); fact("Herramientas", brain.tools) }
                }
                switch brain.access {
                case .key:
                    SecureField("Pega aquí tu clave", text: $vm.key).textFieldStyle(.roundedBorder)
                    HStack {
                        Button("Conseguir una clave") { vm.open(brain.keyURL) }.buttonStyle(.link)
                        if status.providers.contains(brain.provider) {
                            Text("· Ya hay una clave guardada: deja el campo vacío para seguir usándola.").foregroundStyle(.secondary)
                        }
                    }
                case .local:
                    HStack(spacing: 4) {
                        Text("Abre Ollama y descarga al menos un modelo. Si no lo tienes:").foregroundStyle(.secondary)
                        Button("descargar Ollama") { vm.open(brain.downloadURL) }.buttonStyle(.link)
                    }
                case .login:
                    Text("Se abre Terminal con el inicio de sesión de OpenClaw. Cuando termines, vuelve aquí y pulsa «Usar este cerebro».")
                        .foregroundStyle(.secondary)
                    Button("Iniciar sesión en Terminal") { vm.openTerminal(wizard: false) }
                }
                if !vm.models.isEmpty {
                    Picker("Modelo", selection: $vm.model) {
                        Text(brain.freeOnly ? "El mejor gratis (se prueban)" : "El recomendado").tag("")
                        ForEach(vm.models, id: \.self) { Text($0).tag($0) }
                    }
                }
                if !status.configured && brain.access != .local {
                    Toggle(isOn: $vm.acceptRisk) {
                        Text("Entiendo que el agente de OpenClaw puede actuar en este Mac: leer y cambiar archivos, ejecutar órdenes y usar las cuentas que le conecte.")
                    }
                    .padding(8)
                    .background(RoundedRectangle(cornerRadius: 8).fill(Color.orange.opacity(0.12)))
                }
                HStack {
                    Button("Usar este cerebro") { vm.apply() }.buttonStyle(.borderedProminent)
                    if vm.working { ProgressView().controlSize(.small) }
                }
            }
        }
    }

    private func fact(_ title: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(title).font(.caption).foregroundStyle(.secondary)
            Text(value).fixedSize(horizontal: false, vertical: true)
        }
    }
}

@MainActor
final class CerebroWindowController: NSObject, NSWindowDelegate {
    private var window: NSWindow?
    let vm = CerebroViewModel()

    func show() {
        if window == nil {
            let w = NSWindow(contentRect: .zero, styleMask: [.titled, .closable], backing: .buffered, defer: false)
            w.title = "Cerebro de Mónica"
            w.isReleasedWhenClosed = false
            w.contentView = NSHostingView(rootView: CerebroView(vm: vm))
            w.delegate = self
            w.center()
            window = w
        } else {
            vm.load()
        }
        window?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func windowWillClose(_ notification: Notification) {
        window = nil
    }
}
