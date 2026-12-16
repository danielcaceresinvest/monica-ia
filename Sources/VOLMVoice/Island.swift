import AppKit
import Combine
import SwiftUI
import VOLMVoiceCore

final class IslandViewModel: ObservableObject {
    /// The island only shows while a conversation is going on; waiting and offline both rest behind the notch.
    static func isOpen(_ state: VoiceState) -> Bool { state != .idle && state != .offline }

    @Published var state: VoiceState = .offline {
        didSet {
            let wasOpen = Self.isOpen(oldValue), isOpen = Self.isOpen(state)
            if wasOpen != isOpen { animation = isOpen ? IslandMetrics.morph : IslandMetrics.close } else { animation = IslandMetrics.settle }
            followWords()
        }
    }
    /// How the next layout change moves: bouncy when opening, no overshoot when closing.
    private(set) var animation = IslandMetrics.settle
    @Published var subtitles = Subtitles(status: "Conectando") {
        didSet {
            // Hers wait for yours to leave before they take their place.
            if subtitles.you.isEmpty, !oldValue.you.isEmpty, !subtitles.her.isEmpty { animation = IslandMetrics.settle.delay(0.34) }
            followWords()
        }
    }
    /// When each word lights up.
    private(set) var yourWords = WordTrack(.heard)
    private(set) var herWords = WordTrack(.spoken)
    /// The screen's top edge and the shape she takes there.
    @Published var top = ScreenTop(cutout: .none)
    @Published var shape = IslandShape.island
    var placement: ScreenTop.Placement { top.placement(shape) }

    private func followWords() {
        let now = Date.timeIntervalSinceReferenceDate
        yourWords.update(subtitles.you, at: now)
        herWords.update(subtitles.her, at: now)
        if state != .speaking { herWords.finish(at: now) }
    }
}

enum IslandMetrics {
    /// The panel never resizes; the island grows and shrinks inside it.
    static let panelSize = CGSize(width: 580, height: 480)
    static let openWidth: CGFloat = 430
    static let textWidth: CGFloat = 362
    static let yourSize: CGFloat = 13
    static let herSize: CGFloat = 17
    static let herLines = 4
    /// How high the light can reach.
    static let lightHeight: CGFloat = 148
    /// Opening bounces. Closing must not: any overshoot would pull the island in behind the notch.
    /// It also waits for the words to leave.
    static let morph = Animation.spring(response: 0.48, dampingFraction: 0.72)
    static let close = Animation.smooth(duration: 0.42).delay(0.2)
    static let settle = Animation.spring(response: 0.36, dampingFraction: 0.86)
}

/// Her outline. The island is round on every corner. The notch hangs from the top of the screen: small
/// concave ears where it meets the edge, round convex corners at the bottom. Both radii animate.
struct IslandOutline: Shape {
    let shape: IslandShape
    /// Of the ears; the island has none.
    var topRadius: CGFloat
    var bottomRadius: CGFloat

    var animatableData: AnimatablePair<CGFloat, CGFloat> {
        get { AnimatablePair(topRadius, bottomRadius) }
        set { topRadius = newValue.first; bottomRadius = newValue.second }
    }

    func path(in rect: CGRect) -> Path {
        if shape == .island {
            return Path(roundedRect: rect, cornerRadius: max(0, min(bottomRadius, rect.height / 2, rect.width / 2)), style: .continuous)
        }
        let t = max(0, min(topRadius, rect.width / 4, rect.height))
        let b = max(0, min(bottomRadius, rect.height / 2, (rect.width - 2 * t) / 2))
        var p = Path()
        p.move(to: CGPoint(x: rect.minX, y: rect.minY))
        p.addQuadCurve(to: CGPoint(x: rect.minX + t, y: rect.minY + t), control: CGPoint(x: rect.minX + t, y: rect.minY))
        p.addLine(to: CGPoint(x: rect.minX + t, y: rect.maxY - b))
        p.addQuadCurve(to: CGPoint(x: rect.minX + t + b, y: rect.maxY), control: CGPoint(x: rect.minX + t, y: rect.maxY))
        p.addLine(to: CGPoint(x: rect.maxX - t - b, y: rect.maxY))
        p.addQuadCurve(to: CGPoint(x: rect.maxX - t, y: rect.maxY - b), control: CGPoint(x: rect.maxX - t, y: rect.maxY))
        p.addLine(to: CGPoint(x: rect.maxX - t, y: rect.minY + t))
        p.addQuadCurve(to: CGPoint(x: rect.maxX, y: rect.minY), control: CGPoint(x: rect.maxX - t, y: rect.minY))
        p.closeSubpath()
        return p
    }
}

extension ToolFlavor {
    var symbol: String {
        switch self {
        case .web: return "globe"
        case .mail: return "envelope"
        case .calendar: return "calendar"
        case .drive: return "externaldrive"
        case .screen: return "eye"
        case .notes: return "note.text"
        case .music: return "music.note"
        case .files: return "doc"
        case .code: return "chevron.left.forwardslash.chevron.right"
        case .draw: return "scribble"
        case .memory: return "brain"
        case .generic: return "gearshape"
        }
    }
}

extension Card.Kind {
    var symbol: String {
        switch self {
        case .confirm: return "questionmark.circle"
        case .mail: return "envelope"
        case .event: return "calendar"
        case .music: return "music.note"
        case .note: return "note.text"
        case .file: return "doc"
        case .screen: return "eye"
        case .info: return "sparkle"
        }
    }
}

/// What Mónica puts on screen: the email before it goes out, the event she made, a yes/no question.
struct CardView: View {
    let card: Card
    let width: CGFloat
    var scale: CGFloat = 1
    let onAnswer: (Bool) -> Void

    private let paper = Color(nsColor: Palette.paper)
    private let accent = Color(nsColor: Palette.accent)

    private func answer(_ label: String, filled: Bool, yes: Bool) -> some View {
        Text(label)
            .font(Fonts.text(13 * scale, weight: .medium))
            .foregroundStyle(filled ? Color(nsColor: Palette.onAccent) : paper)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 8 * scale)
            .background(Capsule().fill(filled ? accent : paper.opacity(0.12)))
            .contentShape(Capsule())
            .onTapGesture { onAnswer(yes) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10 * scale) {
            HStack(alignment: .top, spacing: 10 * scale) {
                Image(systemName: card.kind.symbol)
                    .font(.system(size: 14 * scale, weight: .medium))
                    .foregroundStyle(card.needsAnswer ? accent : paper)
                    .frame(width: 18 * scale)
                VStack(alignment: .leading, spacing: 3 * scale) {
                    Text(card.title)
                        .font(Fonts.text(13 * scale))
                        .foregroundStyle(paper)
                        .lineLimit(2)
                    if !card.detail.isEmpty {
                        Text(card.detail)
                            .font(Fonts.text(12 * scale))
                            .foregroundStyle(paper.opacity(0.62))
                            .lineLimit(3)
                    }
                }
                Spacer(minLength: 0)
            }
            if card.needsAnswer {
                HStack(spacing: 8 * scale) {
                    answer("No", filled: false, yes: false)
                    answer("Sí, hazlo", filled: true, yes: true)
                }
            }
        }
        .multilineTextAlignment(.leading)
        .padding(12 * scale)
        .frame(width: width, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 14 * scale, style: .continuous).fill(paper.opacity(0.08)))
        .overlay(RoundedRectangle(cornerRadius: 14 * scale, style: .continuous).stroke(paper.opacity(0.12), lineWidth: 1))
    }
}

struct IslandView: View {
    @ObservedObject var vm: IslandViewModel
    let light: LightModel
    let onTap: () -> Void
    let onAnswer: (Bool) -> Void
    let onSize: (CGSize) -> Void

    /// Changes when the island needs another line, so height changes spring instead of jumping.
    private var layoutKey: Int {
        let width = IslandMetrics.textWidth
        return SplitText.rows(vm.yourWords.words, size: IslandMetrics.yourSize, lines: YourWords.lines, width: width)
            + SplitText.rows(vm.herWords.words, size: IslandMetrics.herSize, lines: IslandMetrics.herLines, width: width) * 100
            + (vm.subtitles.card.map { 10_000 + ($0.needsAnswer ? 10_000 : 0) + $0.detail.count / 40 * 20_000 } ?? 0)
    }

    var body: some View {
        let place = vm.placement
        let open = IslandViewModel.isOpen(vm.state)
        let floats = vm.shape == .island
        let topRadius: CGFloat = floats ? 0 : open ? 12 : 7
        let textWidth = IslandMetrics.textWidth

        VStack(spacing: 0) {
            Color.clear.frame(height: open ? place.covered : place.restHeight)
            if open {
                VStack(spacing: 8) {
                    if !vm.subtitles.you.isEmpty {
                        YourWords(words: vm.yourWords.words, listening: vm.state == .listening, size: IslandMetrics.yourSize, width: textWidth)
                            .transition(.split)
                    }
                    if !vm.subtitles.her.isEmpty {
                        HerWords(words: vm.herWords.words, size: IslandMetrics.herSize, lines: IslandMetrics.herLines, width: textWidth)
                            .transition(.split)
                    }
                    if let card = vm.subtitles.card {
                        CardView(card: card, width: textWidth, onAnswer: onAnswer)
                            .padding(.vertical, 2)
                            .transition(.focus)
                    }
                    StatusLine(subtitles: vm.subtitles, state: vm.state, size: 11)
                        .frame(width: textWidth)
                }
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, place.covered > 0 ? 12 : 22)
                // Room at the bottom for the light to show without words on top.
                .padding(.bottom, 52)
                .transition(.focus)
            }
        }
        .frame(width: open ? IslandMetrics.openWidth : place.restWidth)
        .background(alignment: .bottom) {
            // The light comes up from the lower edge, behind the words.
            LightView(model: light, active: open)
                .frame(height: IslandMetrics.lightHeight)
                .padding(.horizontal, topRadius)
                .opacity(open ? 1 : 0)
                .allowsHitTesting(false)
        }
        .background(Color.black)
        .clipShape(IslandOutline(shape: vm.shape, topRadius: topRadius, bottomRadius: open ? (floats ? 38 : 32) : (floats ? place.restHeight / 2 : 11)))
        .background(alignment: .top) {
            // The resting shape is always there, so she can never look smaller than the notch she hangs from.
            if !floats {
                IslandOutline(shape: .notch, topRadius: 7, bottomRadius: 11)
                    .fill(Color.black)
                    .frame(width: place.restWidth, height: place.restHeight)
            }
        }
        .onGeometryChange(for: CGSize.self) { $0.size } action: { onSize($0) }
        .contentShape(Rectangle())
        .onTapGesture(perform: onTap)
        .padding(.top, open ? place.openTop : place.restTop)
        .animation(vm.animation, value: open ? layoutKey : -1)
        .opacity(open || !place.fades ? 1 : 0)
        .animation(open ? .easeOut(duration: 0.12) : .easeIn(duration: 0.14).delay(0.5), value: open)
        .frame(width: IslandMetrics.panelSize.width, height: IslandMetrics.panelSize.height, alignment: .top)
    }
}

final class IslandPanel: NSPanel {
    init(content: NSView) {
        super.init(contentRect: NSRect(origin: .zero, size: IslandMetrics.panelSize),
                   styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        isOpaque = false
        backgroundColor = .clear
        hasShadow = false
        level = .popUpMenu
        collectionBehavior = [.canJoinAllSpaces, .stationary, .fullScreenAuxiliary, .ignoresCycle]
        isMovable = false
        hidesOnDeactivate = false
        ignoresMouseEvents = true
        contentView = content
    }

    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

private extension NSScreen {
    /// What this screen's top edge is like.
    var top: ScreenTop {
        var panel: (width: Int, height: Int)?
        if let number = deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber, CGDisplayIsBuiltin(number.uint32Value) != 0 {
            let options = [kCGDisplayShowDuplicateLowResolutionModes: true] as CFDictionary
            let modes = CGDisplayCopyAllDisplayModes(number.uint32Value, options) as? [CGDisplayMode] ?? []
            // kDisplayModeNativeFlag: the panel's own pixels, whatever the resolution in use.
            panel = modes.first { $0.ioFlags & 0x0200_0000 != 0 }.map { ($0.pixelWidth, $0.pixelHeight) }
        }
        var cutoutWidth: CGFloat = 0
        if let left = auxiliaryTopLeftArea, let right = auxiliaryTopRightArea { cutoutWidth = max(0, right.minX - left.maxX) }
        return ScreenTop(panel: panel, barHeight: safeAreaInsets.top, cutoutWidth: cutoutWidth,
                         menuBarHeight: max(NSStatusBar.system.thickness, frame.maxY - visibleFrame.maxY))
    }
}

/// Pins a fixed transparent panel to the top of the screen. The island animates inside it;
/// the panel only takes clicks while the pointer is over the island itself.
@MainActor
final class IslandController {
    let vm: IslandViewModel
    private var panel: IslandPanel!
    private var islandSize: CGSize = .zero
    private var mouseTimer: Timer?
    private var bag = Set<AnyCancellable>()

    init(vm: IslandViewModel, light: LightModel, onTap: @escaping () -> Void, onAnswer: @escaping (Bool) -> Void) {
        self.vm = vm
        let view = IslandView(vm: vm, light: light, onTap: onTap, onAnswer: onAnswer) { [weak self] size in
            MainActor.assumeIsolated { self?.islandSize = size }
        }
        let hosting = NSHostingView(rootView: view)
        hosting.sizingOptions = []
        hosting.frame = NSRect(origin: .zero, size: IslandMetrics.panelSize)
        panel = IslandPanel(content: hosting)
        NotificationCenter.default.publisher(for: NSApplication.didChangeScreenParametersNotification)
            .sink { [weak self] _ in MainActor.assumeIsolated { self?.layout() } }
            .store(in: &bag)
        mouseTimer = Timer.scheduledTimer(withTimeInterval: 0.05, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.trackPointer() }
        }
        layout()
    }

    /// The shape picked in the settings, or nil for the one that suits the screen.
    var chosenShape: IslandShape? {
        didSet { if chosenShape != oldValue { layout() } }
    }

    func layout() {
        // The screen with a notch or an island, if there is one.
        let screens = NSScreen.screens.map { ($0, $0.top) }
        guard let (screen, top) = screens.first(where: { $0.1.cutout != .none }) ?? NSScreen.main.map({ ($0, $0.top) }) else { return }
        let shape = top.shape(chosen: chosenShape)
        if vm.top != top { vm.top = top }
        if vm.shape != shape { vm.shape = shape }
        Log.write("island: \(shape.rawValue) at \(top.cutout) on \(screen.frame.size)")
        // Without a cutout to hide in, she stays below the menu bar.
        let edge = top.cutout == .none ? screen.visibleFrame.maxY : screen.frame.maxY
        let size = IslandMetrics.panelSize
        let frame = NSRect(x: screen.frame.midX - size.width / 2, y: edge - size.height, width: size.width, height: size.height)
        if panel.frame != frame { panel.setFrame(frame, display: true) }
        if !panel.isVisible { panel.orderFrontRegardless() }
    }

    func logDiagnostics() {
        Log.write("island: visible=\(panel.isVisible) onActiveSpace=\(panel.isOnActiveSpace) occluded=\(!panel.occlusionState.contains(.visible)) frame=\(panel.frame) level=\(panel.level.rawValue) alpha=\(panel.alphaValue) islandSize=\(islandSize) state=\(vm.state.rawValue) content=\(panel.contentView?.frame ?? .zero)")
    }

    private var rescues = 0

    /// Nothing renders while the panel is off the active Space, so put it back if that ever happens.
    private func keepOnScreen() {
        if panel.isOnActiveSpace && panel.isVisible {
            rescues = 0
            return
        }
        guard rescues < 3 else { return }
        rescues += 1
        Log.write("island: off the active space, bringing it back (\(rescues)/3)")
        panel.orderFrontRegardless()
    }

    private func trackPointer() {
        keepOnScreen()
        let frame = panel.frame
        let place = vm.placement, open = IslandViewModel.isOpen(vm.state)
        let island = NSRect(x: frame.midX - islandSize.width / 2, y: frame.maxY - (open ? place.openTop : place.restTop) - islandSize.height,
                            width: islandSize.width, height: islandSize.height)
        let inside = (open || !place.fades) && island.contains(NSEvent.mouseLocation)
        if panel.ignoresMouseEvents == inside { panel.ignoresMouseEvents = !inside }
    }
}
