import Testing
@testable import VOLMVoiceCore

@Suite struct PersonaTests {
    @Test func leavesTheQuestionAloneWhileSheIsHerself() {
        var prompt = PersonaPrompt()
        #expect(prompt.wrap("¿Qué hora es?", chosen: .normal) == "¿Qué hora es?")
    }

    @Test func tellsHerHowToTalkWithEachQuestionAndOnceToStop() {
        var prompt = PersonaPrompt()
        for _ in 0..<2 {
            let text = prompt.wrap("¿Qué hora es?", chosen: .paisa)
            #expect(text.contains("Medellín") && text.hasSuffix("\n\n¿Qué hora es?"))
        }
        #expect(prompt.wrap("¿Y mañana?", chosen: .normal).contains("tono normal"))
        #expect(prompt.wrap("Gracias.", chosen: .normal) == "Gracias.")
    }

    @Test func isHerselfInFrontOfOtherPeople() {
        #expect(Persona.paisa.now(audience: true) == .normal)
        var prompt = PersonaPrompt()
        for _ in 0..<2 { #expect(prompt.wrap("Hola.", chosen: .paisa, audience: true).contains("sin coqueteo")) }
    }

    @Test func spellsTheAccent() {
        #expect(Persona.paisa.accented("El corazón hace cosas en la piscina, Cecilia.") == "El corasón hase cosas en la pisina, Sesilia.")
        #expect(Persona.paisa.accented("Una pizza, una acción y mucho calor.") == "Una pitsa, una acsión y mucho calor.")
        #expect(Persona.normal.accented("El corazón.") == "El corazón.")
    }
}
