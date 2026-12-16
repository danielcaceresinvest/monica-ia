/// Where each word of a centred text goes, so that every word can be drawn on its own. Places are counted
/// from the start of the line: when a word joins, the line makes room by moving as one piece.
public struct WordFlow: Equatable, Sendable {
    public struct Place: Equatable, Sendable {
        public var line: Int
        /// The middle of the word, from the start of its line.
        public var middle: Double

        public init(line: Int, middle: Double) {
            self.line = line
            self.middle = middle
        }
    }

    public struct Line: Equatable, Sendable {
        public var words: Range<Int>
        /// The room left on each side.
        public var margin: Double

        public init(words: Range<Int>, margin: Double) {
            self.words = words
            self.margin = margin
        }
    }

    public let places: [Place]
    public let lines: [Line]

    /// `widths` is what each word takes up, and `width` the room there is. A word wider than that gets a line to itself.
    public init(widths: [Double], space: Double, width: Double) {
        var lines: [(words: Range<Int>, width: Double)] = []
        for (index, word) in widths.enumerated() {
            let word = min(word, width)
            if let last = lines.last, last.width + space + word <= width {
                lines[lines.count - 1] = (last.words.lowerBound..<index + 1, last.width + space + word)
            } else {
                lines.append((index..<index + 1, word))
            }
        }
        places = lines.enumerated().flatMap { number, line in
            var left = 0.0
            return line.words.map { index in
                let word = min(widths[index], width)
                defer { left += word + space }
                return Place(line: number, middle: left + word / 2)
            }
        }
        self.lines = lines.map { Line(words: $0.words, margin: (width - $0.width) / 2) }
    }

    /// The line at the top when only `lines` fit and `said` words have come in: the newest one always shows.
    public func firstLine(said: Int, showing lines: Int) -> Int {
        guard said > 0, !places.isEmpty else { return 0 }
        return max(0, places[min(said, places.count) - 1].line - lines + 1)
    }
}
