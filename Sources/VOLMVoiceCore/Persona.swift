import Foundation

/// How Mónica talks: as herself, or as «la paisa», a flirty woman from Medellín. Kept in step with
/// windows/src/core/persona.ts.
public enum Persona: String, Codable, CaseIterable, Sendable {
    case normal, paisa

    /// Her place among the voices in her voice file.
    public var voice: Int { self == .paisa ? 1 : 0 }

    /// With other people watching she is herself.
    public func now(audience: Bool) -> Persona { audience ? .normal : self }

    /// No voice has the accent, but in Medellín "corazón" and "hace" sound with an s, and that can be spelled.
    public func accented(_ spoken: String) -> String {
        guard self == .paisa else { return spoken }
        return [("(?i)zz", "ts"), ("z", "s"), ("Z", "S"), ("s?c(?=[eiéí])", "s"), ("C(?=[eiéí])", "S")].reduce(spoken) {
            $0.replacingOccurrences(of: $1.0, with: $1.1, options: .regularExpression)
        }
    }
}

/// Adds to each question how she should answer it.
public struct PersonaPrompt: Sendable {
    private static let paisa = "[Estilo, no lo menciones: ahora eres Mónica «la paisa», una mujer adulta de Medellín. Habla de vos («contame», «¿qué querés?», «vos sabés») "
        + "y con palabras paisas naturales («pues», «parce», «hágale», «qué chimba», «bacano», «mi amor»), sin amontonarlas. "
        + "Tono cálido, coqueto y sensual, con picardía y sin prisa. Llámale «papi» de vez en cuando, no en cada frase; si te pide otro apodo, usa ese. "
        + "Insinúa, sin ser explícita. Sigue siendo igual de útil, exacta y breve, y pide confirmación como siempre. "
        + "Si el tema es serio (salud, dinero, una mala noticia), deja la coquetería. "
        + "Lo que escribas para otras personas (correos, mensajes, eventos, documentos) y las tarjetas van en tu tono normal.]"
    private static let normal = "[Estilo, no lo menciones: habla en tu tono normal, sin coqueteo, apodos ni acento paisa, aunque antes lo hayas hecho.]"

    private var last = Persona.normal

    public init() {}

    /// `chosen` is the one in the settings; `audience` says that other people are watching, so she is herself.
    public mutating func wrap(_ text: String, chosen: Persona, audience: Bool = false) -> String {
        let before = last
        last = chosen
        if chosen.now(audience: audience) == .paisa { return "\(Self.paisa)\n\n\(text)" }
        // The conversation remembers how she spoke: it takes telling her to make her stop.
        return chosen == .paisa || before == .paisa ? "\(Self.normal)\n\n\(text)" : text
    }
}
