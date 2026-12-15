import SwiftUI
import VOLMVoiceCore

extension Fonts {
    static func text(_ size: CGFloat, weight: Font.Weight = .regular) -> Font {
        grotesk.map { Font.custom($0, size: size) } ?? .system(size: size, weight: weight)
    }
}

/// Comes and goes with the light: it shines for a moment while it fades.
private struct LitFade: ViewModifier {
    let away: Bool

    func body(content: Content) -> some View {
        content
            .shadow(color: Color(nsColor: Palette.glow).opacity(away ? 1 : 0), radius: 12)
            .opacity(away ? 0 : 1)
    }
}

extension AnyTransition {
    static var lit: AnyTransition {
        .modifier(active: LitFade(away: true), identity: LitFade(away: false)).animation(.easeInOut(duration: 0.5))
    }

    /// For words, which already fade in one by one.
    static var litOut: AnyTransition { .asymmetric(insertion: .identity, removal: lit) }
}

/// Words that fade in out of the light, one by one: yours as they are heard, hers as she says them.
/// The whole text takes its place at once, so nothing moves while it lights up. When it does not fit,
/// it rolls up after the word being said.
struct LitText: View {
    let words: [TimedWord]
    let font: Font
    let color: Color
    let glow: Color
    let lines: Int
    var spacing: CGFloat = 0

    /// Each fade outlasts the gap between words, so they come in as one soft wave.
    private static let fade = 0.78

    /// The time of the last fade that ended: nothing is redrawn until another word comes.
    @State private var settled: Double?
    /// The height there is, and the one it takes down to the newest lit word.
    @State private var room: CGFloat = 0
    @State private var lit: CGFloat = 0

    var body: some View {
        let end = (words.last?.start ?? 0) + Self.fade
        let still = settled == end
        TimelineView(.animation(minimumInterval: nil, paused: still)) { timeline in
            line(at: still ? Double.infinity : timeline.date.timeIntervalSinceReferenceDate)
        }
        .font(font)
        .lineSpacing(spacing)
        .task(id: end) {
            let wait = end - Date.timeIntervalSinceReferenceDate
            if wait > 0 { try? await Task.sleep(for: .seconds(wait)) }
            if !Task.isCancelled { settled = end }
        }
    }

    private func plain(_ words: some Sequence<TimedWord>) -> Text {
        Text(words.map(\.text).joined(separator: " "))
    }

    private func line(at now: Double) -> some View {
        let over = max(0, lit - room)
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
                    .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { lit = $0 }
            }
            .overlay(alignment: .top) {
                ZStack {
                    styled(at: now, glowing: true).blur(radius: 7)
                    styled(at: now, glowing: false)
                }
                .fixedSize(horizontal: false, vertical: true)
                .offset(y: rolled ? -over : 0)
                .animation(.easeInOut(duration: 0.5), value: over)
            }
            .mask {
                // Room around the words for their glow, except above once the first lines leave: they dissolve.
                VStack(spacing: 0) {
                    LinearGradient(colors: [.clear, .black], startPoint: .top, endPoint: .bottom).frame(height: rolled ? 20 : 0)
                    Rectangle()
                }
                .padding(.top, rolled ? 0 : -14)
                .padding([.horizontal, .bottom], -14)
                .animation(.easeInOut(duration: 0.5), value: rolled)
            }
    }

    private func styled(at now: Double, glowing: Bool) -> Text {
        var text = AttributedString()
        for word in words {
            let progress = min(1, max(0, (now - word.start) / Self.fade))
            // Brightest halfway in, gone at the end.
            let shine = sin(progress * .pi)
            let seen = progress * progress * (3 - 2 * progress)
            let tint: Color = glowing ? glow.opacity(shine) : color.mix(with: .white, by: shine).opacity(seen)
            var run = AttributedString(text.characters.isEmpty ? word.text : " " + word.text)
            run.foregroundColor = tint
            text.append(run)
        }
        return Text(text)
    }
}

/// What you said. Once she has it, it steps back.
struct YourWords: View {
    let words: [TimedWord]
    let listening: Bool
    let size: CGFloat

    var body: some View {
        LitText(words: words, font: Fonts.text(size), color: Color(nsColor: Palette.silver), glow: Color(nsColor: Palette.silver), lines: 2)
            .opacity(listening ? 1 : 0.66)
            .animation(.easeInOut(duration: 0.5), value: listening)
    }
}

/// What she answers, lit at the pace she says it.
struct HerWords: View {
    let words: [TimedWord]
    let size: CGFloat
    var weight = Font.Weight.regular
    let lines: Int

    var body: some View {
        LitText(words: words, font: Fonts.text(size, weight: weight), color: Color(nsColor: Palette.paper), glow: Color(nsColor: Palette.glow),
                lines: lines, spacing: size * 0.13)
    }
}

/// What she is doing, under the words. Another status fades in like they do; the seconds counting down do not.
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
            .transition(.lit)
        }
        .animation(.easeInOut(duration: 0.5), value: words)
    }
}
