import SwiftUI
import VOLMVoiceCore

extension Fonts {
    static func text(_ size: CGFloat, weight: Font.Weight = .regular) -> Font {
        grotesk.map { Font.custom($0, size: size) } ?? .system(size: size, weight: weight)
    }

    /// The same font as `text`, to measure with.
    static func measure(_ size: CGFloat, weight: Font.Weight = .regular) -> NSFont {
        grotesk.flatMap { NSFont(name: $0, size: size) } ?? .systemFont(ofSize: size, weight: weight == .medium ? .medium : .regular)
    }

    static func width(_ text: String, _ font: NSFont) -> CGFloat {
        (text as NSString).size(withAttributes: [.font: font]).width
    }

    static func lineHeight(_ font: NSFont) -> CGFloat {
        (font.ascender - font.descender + font.leading).rounded(.up)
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

extension AnyTransition {
    static var focus: AnyTransition {
        .asymmetric(insertion: .modifier(active: OutOfFocus(away: 1), identity: OutOfFocus(away: 0)).animation(.timingCurve(0.165, 0.84, 0.44, 1, duration: 0.72)),
                    removal: .modifier(active: OutOfFocus(away: -1), identity: OutOfFocus(away: 0)).animation(.easeIn(duration: 0.36)))
    }

    /// For `SplitText`, whose words come in one by one and leave together.
    static var split: AnyTransition { .asymmetric(insertion: .identity, removal: .focus) }
}

/// Text that comes into focus word by word: yours as it is heard, hers as she says it.
/// Each word is a view of its own, in a place worked out beforehand. When the text does not fit, it rolls
/// up after the word being said. (A `TextRenderer` did this until macOS 27, where it draws the text out of
/// place, cuts it and drops whole frames.)
struct SplitText: View {
    let words: [TimedWord]
    let size: CGFloat
    var weight = Font.Weight.regular
    let color: Color
    let lines: Int
    var spacing: CGFloat = 0
    let width: CGFloat

    /// Arrival decelerates (GSAP's power3.out). Each word outlasts the gap to the next, so they come in as one soft wave.
    private static let arrive = Animation.timingCurve(0.165, 0.84, 0.44, 1, duration: 0.72)

    /// How many words have come in.
    @State private var said = 0

    /// How many lines the text takes up on screen.
    static func rows(_ words: [TimedWord], size: CGFloat, weight: Font.Weight = .regular, lines: Int, width: CGFloat) -> Int {
        min(lines, flow(words, size: size, weight: weight, width: width).lines.count)
    }

    private static func flow(_ words: [TimedWord], size: CGFloat, weight: Font.Weight, width: CGFloat) -> WordFlow {
        let font = Fonts.measure(size, weight: weight)
        return WordFlow(widths: words.map { Fonts.width($0.text, font) }, space: Fonts.width(" ", font), width: width)
    }

    var body: some View {
        let flow = Self.flow(words, size: size, weight: weight, width: width)
        let now = Date.timeIntervalSinceReferenceDate
        // After another answer takes the place of this one, `said` still counts the old words.
        let said = min(said, words.prefix { $0.start <= now }.count)
        let first = flow.firstLine(said: said, showing: lines)
        let pitch = Fonts.lineHeight(Fonts.measure(size, weight: weight)) + spacing
        ZStack(alignment: .topLeading) {
            ForEach(Array(flow.lines.enumerated()), id: \.offset) { number, line in
                // The lines that have rolled past leave upwards, out of focus, like everything else.
                let passed = number < first
                ZStack {
                    ForEach(line.words, id: \.self) { index in
                        piece(words[index].text, here: index < said, passed: passed)
                            .animation(.easeInOut(duration: 0.4), value: passed)
                            .position(x: flow.places[index].middle, y: pitch / 2)
                            .transition(.identity)
                    }
                }
                .frame(width: width, height: pitch)
                // A new word makes room for itself: the line glides, all in one piece, the new word too.
                .geometryGroup()
                .offset(x: line.margin)
                .animation(Self.arrive, value: line.margin)
                // The lines still to come wait where the last one goes, not on top of what is below the text.
                .offset(y: pitch * CGFloat(min(number - first, lines - 1)) - spacing / 2)
                .animation(.easeInOut(duration: 0.5), value: first)
                .transition(.identity)
            }
        }
        .frame(width: width, height: max(0, CGFloat(min(lines, flow.lines.count)) * pitch - spacing), alignment: .topLeading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: words.map(\.text).joined(separator: " ")))
        .task(id: words) {
            while !Task.isCancelled {
                let now = Date.timeIntervalSinceReferenceDate
                let count = words.prefix { $0.start <= now }.count
                if self.said != count { self.said = count }
                guard count < words.count else { return }
                try? await Task.sleep(for: .seconds(max(0.005, words[count].start - now)))
            }
        }
    }

    private func piece(_ text: String, here: Bool, passed: Bool) -> some View {
        Text(verbatim: text)
            .font(Fonts.text(size, weight: weight))
            .foregroundStyle(color)
            .lineLimit(1)
            .frame(maxWidth: width)
            .fixedSize()
            .blur(radius: size * (here ? passed ? 0.5 : 0 : 0.6))
            .opacity(here && !passed ? 1 : 0)
            .offset(y: size * (here ? passed ? -0.4 : 0 : 0.5))
            .animation(Self.arrive, value: here)
    }
}

/// What you said. Once she has it, it steps back.
struct YourWords: View {
    let words: [TimedWord]
    let listening: Bool
    let size: CGFloat
    let width: CGFloat
    static let lines = 2

    var body: some View {
        SplitText(words: words, size: size, color: Color(nsColor: Palette.silver), lines: Self.lines, width: width)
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
    let width: CGFloat

    var body: some View {
        SplitText(words: words, size: size, weight: weight, color: Color(nsColor: Palette.paper), lines: lines, spacing: size * 0.13, width: width)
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
        .frame(maxWidth: .infinity)
        // The new status moves along with the old one when the words above need more room, or less.
        .geometryGroup()
    }
}
