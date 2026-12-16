import Testing
@testable import VOLMVoiceCore

@Suite struct WordFlowTests {
    @Test func centresEachLine() {
        let flow = WordFlow(widths: [30, 20, 60], space: 10, width: 100)
        // 30 + 10 + 20 = 60, so 20 are left on each side.
        #expect(flow.lines == [.init(words: 0..<2, margin: 20), .init(words: 2..<3, margin: 20)])
        #expect(flow.places == [.init(line: 0, middle: 15), .init(line: 0, middle: 50), .init(line: 1, middle: 30)])
    }

    @Test func aNewWordMovesTheLineAndNotItsWords() {
        let before = WordFlow(widths: [30, 20], space: 10, width: 100), after = WordFlow(widths: [30, 20, 20], space: 10, width: 100)
        #expect(Array(after.places.prefix(2)) == before.places)
        #expect(before.lines[0].margin == 20 && after.lines[0].margin == 5)
    }

    @Test func fillsALineToItsEdge() {
        #expect(WordFlow(widths: [45, 45], space: 10, width: 100).lines.count == 1)
        #expect(WordFlow(widths: [45, 46], space: 10, width: 100).lines.count == 2)
    }

    @Test func aWordWiderThanTheRoomStaysInside() {
        let flow = WordFlow(widths: [20, 400, 20], space: 10, width: 100)
        #expect(flow.places.map(\.line) == [0, 1, 2])
        #expect(flow.lines[1].margin == 0 && flow.places[1].middle == 50)
    }

    @Test func rollsUpAfterTheNewestWord() {
        let flow = WordFlow(widths: Array(repeating: 80, count: 5), space: 10, width: 100)
        #expect((0...6).map { flow.firstLine(said: $0, showing: 2) } == [0, 0, 0, 1, 2, 3, 3])
        #expect(flow.firstLine(said: 5, showing: 5) == 0)
    }

    @Test func nothingToPlace() {
        let flow = WordFlow(widths: [], space: 10, width: 100)
        #expect(flow.places.isEmpty && flow.lines.isEmpty && flow.firstLine(said: 3, showing: 2) == 0)
    }
}
