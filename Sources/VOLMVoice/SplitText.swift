import SwiftUI
import VOLMVoiceCore

extension Fonts {
    static func text(_ size: CGFloat, weight: Font.Weight = .regular) -> Font {
        grotesk.map { Font.custom($0, size: size) } ?? .system(size: size, weight: weight)
    }
}

/// Comes in out of focus from below, and leaves the same way, upwards.
private struct OutOfFocus: ViewModifier {
    /// 1 below its place, -1 above it, 0 in it.
    let away: CGFloat

    func body(content: Content) -> some View {
        content
            .blur(radius: abs(away) * 8)
            .opacity(away == 0 ? 1 : 0)
            .offset(y: away * 7)
    }
}

private extension EnvironmentValues {
    /// 0 while a text is there, 1 once it has left.
    @Entry var splitTextExit = 0.0
}

private struct SplitTextExit: ViewModifier, Animatable {
    var progress: Double
    var animatableData: Double {
        get { progress }
        set { progress = newValue }
    }

    func body(content: Content) -> some View {
        content.environment(\.splitTextExit, progress)
    }
}

extension AnyTransition {
    static var focus: AnyTransition {
        .asymmetric(insertion: .modifier(active: OutOfFocus(away: 1), identity: OutOfFocus(away: 0)).animation(.timingCurve(0.165, 0.84, 0.44, 1, duration: 0.72)),
                    removal: .modifier(active: OutOfFocus(away: -1), identity: OutOfFocus(away: 0)).animation(.easeIn(duration: 0.36)))
    }

    /// For `SplitText`, whose words come and go one by one.
    static var split: AnyTransition {
        .asymmetric(insertion: .identity, removal: .modifier(active: SplitTextExit(progress: 1), identity: SplitTextExit(progress: 0)).animation(.linear(duration: 0.5)))
    }
}

/// Which word a piece of text belongs to.
private struct WordIndex: TextAttribute {
    let value: Int
}

/// Draws each word as it comes into focus and rises to its place, or as it leaves.
private struct SplitTextRenderer: TextRenderer {
    let words: [TimedWord]
    let now: Double
    let exit: Double
    let size: CGFloat

    /// Each word outlasts the gap to the next, so they come in as one soft wave.
    static let entrance = 0.72
    /// Share of the exit between the first word leaving and the last.
    private static let exitStagger = 0.32

    /// Words out of focus spill over their lines.
    var displayPadding: EdgeInsets { EdgeInsets(top: size, leading: size, bottom: size, trailing: size) }

    func draw(layout: Text.Layout, in context: inout GraphicsContext) {
        for run in layout.flatMap({ $0 }) {
            let index = run[WordIndex.self]?.value ?? 0
            guard words.indices.contains(index) else { continue }
            // Arrival decelerates (GSAP's power3.out); leaving accelerates.
            let here = 1 - pow(1 - min(1, max(0, (now - words[index].start) / Self.entrance)), 4)
            let turn = Double(index) / Double(words.count) * Self.exitStagger
            let gone = pow(min(1, max(0, (exit - turn) / (1 - Self.exitStagger))), 2)
            guard here > 0, gone < 1 else { continue }
            var word = context
            word.opacity = here * (1 - gone)
            word.translateBy(x: 0, y: size * (0.5 * (1 - here) - 0.4 * gone))
            let blur = size * (0.6 * (1 - here) + 0.5 * gone)
            if blur > 0.1 { word.addFilter(.blur(radius: blur)) }
            word.draw(run)
        }
    }
}

/// Text that comes into focus word by word: yours as it is heard, hers as she says it.
/// The whole text takes its place at once, so nothing moves while it comes in. When it does not fit,
/// it rolls up after the word being said.
struct SplitText: View {
    let words: [TimedWord]
    let size: CGFloat
    var weight = Font.Weight.regular
    let color: Color
    let lines: Int
    var spacing: CGFloat = 0

    @Environment(\.splitTextExit) private var exit
    /// The time the last word got to its place: nothing is redrawn until another one comes.
    @State private var settled: Double?
    /// The height there is, and the one it takes down to the newest word.
    @State private var room: CGFloat = 0
    @State private var said: CGFloat = 0

    var body: some View {
        let end = (words.last?.start ?? 0) + SplitTextRenderer.entrance
        let still = settled == end
        let text = split
        TimelineView(.animation(minimumInterval: nil, paused: still)) { timeline in
            line(text, at: still ? .infinity : timeline.date.timeIntervalSinceReferenceDate)
        }
        .font(Fonts.text(size, weight: weight))
        .lineSpacing(spacing)
        .task(id: end) {
            let wait = end - Date.timeIntervalSinceReferenceDate
            if wait > 0 { try? await Task.sleep(for: .seconds(wait)) }
            if !Task.isCancelled { settled = end }
        }
    }

    private func plain(_ words: some Sequence<TimedWord>) -> Text {
        Text(verbatim: words.map(\.text).joined(separator: " "))
    }

    private var split: Text {
        words.enumerated().reduce(Text(verbatim: "")) { text, word in
            let piece = Text(verbatim: (word.offset == 0 ? "" : " ") + word.element.text).customAttribute(WordIndex(value: word.offset))
            return Text("\(text)\(piece)")
        }
    }

    private func line(_ text: Text, at now: Double) -> some View {
        let over = max(0, said - room)
        let rolled = over > 1
        return plain(words)
            .lineLimit(lines)
            .frame(maxWidth: .infinity)
            .hidden()
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { room = $0 }
            .background(alignment: .top) {
                plain(words.prefix(while: { $0.start <= now }))
                    .fixedSize(horizontal: false, vertical: true)
                    .hidden()
                    .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { said = $0 }
            }
            .overlay(alignment: .top) {
                text
                    .foregroundStyle(color)
                    .textRenderer(SplitTextRenderer(words: words, now: now, exit: exit, size: size))
                    .fixedSize(horizontal: false, vertical: true)
                    .offset(y: rolled ? -over : 0)
                    .animation(.easeInOut(duration: 0.5), value: over)
            }
            .mask {
                // Room around the words out of focus, except above once the first lines leave: they dissolve.
                VStack(spacing: 0) {
                    LinearGradient(colors: [.clear, .black], startPoint: .top, endPoint: .bottom).frame(height: rolled ? 20 : 0)
                    Rectangle()
                }
                .padding(.top, rolled ? 0 : -size)
                .padding([.horizontal, .bottom], -size)
                .animation(.easeInOut(duration: 0.5), value: rolled)
            }
    }
}

/// What you said. Once she has it, it steps back.
struct YourWords: View {
    let words: [TimedWord]
    let listening: Bool
    let size: CGFloat

    var body: some View {
        SplitText(words: words, size: size, color: Color(nsColor: Palette.silver), lines: 2)
            .opacity(listening ? 1 : 0.66)
            .animation(.easeInOut(duration: 0.5), value: listening)
    }
}

/// What she answers, at the pace she says it.
struct HerWords: View {
    let words: [TimedWord]
    let size: CGFloat
    var weight = Font.Weight.regular
    let lines: Int

    var body: some View {
        SplitText(words: words, size: size, weight: weight, color: Color(nsColor: Palette.paper), lines: lines, spacing: size * 0.13)
    }
}

/// What she is doing, under the words. Another status comes in like they do; the seconds counting down do not.
struct StatusLine: View {
    let subtitles: Subtitles
    let state: VoiceState
    let size: CGFloat

    var body: some View {
        let words = subtitles.status.filter { !$0.isNumber }
        ZStack {
            HStack(spacing: size * 0.55) {
                if let flavor = subtitles.flavor, state == .thinking {
                    Image(systemName: flavor.symbol).font(.system(size: size, weight: .medium))
                }
                Text(subtitles.status).font(Fonts.text(size)).lineLimit(1)
            }
            .foregroundStyle(Color(nsColor: Palette.paper).opacity(0.78))
            .id(words)
            .transition(.focus)
        }
        .animation(.easeInOut(duration: 0.5), value: words)
    }
}
