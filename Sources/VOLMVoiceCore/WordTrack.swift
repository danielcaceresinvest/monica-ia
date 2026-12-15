import Foundation

public struct TimedWord: Equatable, Sendable {
    public var text: String
    /// Seconds, on the caller's clock.
    public var start: Double

    public init(text: String, start: Double) {
        self.text = text
        self.start = start
    }
}

/// When each word on screen comes in: yours as they are heard, hers at the pace she says them.
///
/// `heard` text grows and changes while you speak: a corrected word keeps its time, so only new ones
/// come in. `spoken` text grows by whole sentences, each one as she starts to say it.
public struct WordTrack: Sendable {
    public enum Kind: Sendable { case heard, spoken }

    /// About how fast the voices speak, spaces included.
    private static let charactersPerSecond = 15.0
    /// Words that arrive together still come in one after another.
    private static let heardStagger = 0.045

    public private(set) var words: [TimedWord] = []
    private let kind: Kind

    public init(_ kind: Kind) {
        self.kind = kind
    }

    public mutating func update(_ text: String, at now: Double) {
        let next = text.split(whereSeparator: \.isWhitespace).map(String.init)
        let follows = kind == .heard || (words.count <= next.count && zip(words, next).allSatisfy { $0.text == $1 })
        var kept = follows ? Array(words.prefix(next.count)) : []
        // A new sentence began, so she has finished the one before, whatever the estimate said.
        if kind == .spoken, next.count > kept.count { kept = Self.finished(kept, at: now) }
        var start = now
        if kind == .heard, let last = kept.last { start = max(now, last.start + Self.heardStagger) }
        words = next.enumerated().map { index, word in
            if index < kept.count { return TimedWord(text: word, start: kept[index].start) }
            let timed = TimedWord(text: word, start: start)
            start += kind == .heard ? Self.heardStagger : Double(Self.spokenLength(word) + 1) / Self.charactersPerSecond + Self.pause(after: word)
            return timed
        }
    }

    /// She stopped speaking: nothing is left waiting.
    public mutating func finish(at now: Double) {
        words = Self.finished(words, at: now)
    }

    private static func finished(_ words: [TimedWord], at now: Double) -> [TimedWord] {
        words.map { TimedWord(text: $0.text, start: min($0.start, now)) }
    }

    /// "17:30" takes as long to say as "diecisiete treinta".
    private static func spokenLength(_ word: String) -> Int {
        word.contains(where: \.isNumber) ? SpokenText.of(word).count : word.count
    }

    private static func pause(after word: String) -> Double {
        guard let last = word.last(where: { !"\"»)".contains($0) }) else { return 0 }
        if ".?!…".contains(last) { return 0.32 }
        return ",;:".contains(last) ? 0.16 : 0
    }
}
