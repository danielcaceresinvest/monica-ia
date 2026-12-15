import Testing
@testable import VOLMVoiceCore

@Suite struct WordTrackTests {
    @Test func yourWordsLightAsTheyAreHeard() {
        var track = WordTrack(.heard)
        track.update("qué tiempo", at: 10)
        #expect(track.words == [TimedWord(text: "qué", start: 10), TimedWord(text: "tiempo", start: 10.045)])
        track.update("¿qué tiempo hace", at: 11)
        #expect(track.words.map(\.text) == ["¿qué", "tiempo", "hace"])
        #expect(track.words.map(\.start) == [10, 10.045, 11])
        track.update("¿qué", at: 12)
        #expect(track.words.map(\.start) == [10])
    }

    @Test func herWordsLightOneAfterAnother() {
        var track = WordTrack(.spoken)
        track.update("En Sevilla, sol.", at: 0)
        let starts = track.words.map(\.start)
        #expect(starts[0] == 0)
        #expect(abs(starts[1] - 3.0 / 15) < 1e-9)
        #expect(abs(starts[2] - starts[1] - (9.0 / 15 + 0.16)) < 1e-9)
    }

    @Test func givesAFigureTheTimeItTakesToSay() {
        var track = WordTrack(.spoken)
        track.update("Son las 17:30 ya.", at: 0)
        let starts = track.words.map(\.start)
        #expect(abs(starts[3] - starts[2] - Double("diecisiete treinta ".count) / 15) < 1e-9)
    }

    @Test func catchesUpWhenTheNextSentenceBeginsOrSheStops() {
        var track = WordTrack(.spoken)
        track.update("Una frase bastante larga.", at: 0)
        track.update("Una frase bastante larga. Y otra más.", at: 0.5)
        #expect(track.words.prefix(4).allSatisfy { $0.start <= 0.5 })
        #expect(track.words[4].start == 0.5)
        #expect(track.words[6].start > 0.5)
        track.finish(at: 0.6)
        #expect(track.words.allSatisfy { $0.start <= 0.6 })
    }

    @Test func startsOverWithAnotherAnswer() {
        var track = WordTrack(.spoken)
        track.update("Hola, Ana.", at: 0)
        track.update("Son las tres.", at: 5)
        #expect(track.words.first == TimedWord(text: "Son", start: 5))
        track.update("", at: 6)
        #expect(track.words.isEmpty)
    }
}
