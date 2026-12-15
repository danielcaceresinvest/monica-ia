import Foundation

/// Writes out what a voice would misread: "12,50 €" becomes "doce euros con cincuenta". The subtitles keep
/// the original. Kept in step with windows/src/core/spokenText.ts.
public enum SpokenText {
    public enum Gender { case masculine, feminine }

    private static let small = ("cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis diecisiete dieciocho diecinueve "
        + "veinte veintiuno veintidós veintitrés veinticuatro veinticinco veintiséis veintisiete veintiocho veintinueve").components(separatedBy: " ")
    private static let tens = "· · · treinta cuarenta cincuenta sesenta setenta ochenta noventa".components(separatedBy: " ")
    private static let hundreds = "· ciento doscientos trescientos cuatrocientos quinientos seiscientos setecientos ochocientos novecientos".components(separatedBy: " ")
    private static let months = "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".components(separatedBy: " ")
    private static let ordinals = ("primero segundo tercero cuarto quinto sexto séptimo octavo noveno décimo undécimo duodécimo decimotercero decimocuarto decimoquinto "
        + "decimosexto decimoséptimo decimoctavo decimonoveno vigésimo").components(separatedBy: " ")
    private static let letters: [Character: String] = [
        "A": "a", "B": "be", "C": "ce", "D": "de", "E": "e", "F": "efe", "G": "ge", "H": "hache", "I": "i", "J": "jota", "K": "ka", "L": "ele", "M": "eme", "N": "ene",
        "Ñ": "eñe", "O": "o", "P": "pe", "Q": "cu", "R": "erre", "S": "ese", "T": "te", "U": "u", "V": "uve", "W": "uve doble", "X": "equis", "Y": "i griega", "Z": "zeta",
    ]

    /// Acronyms with vowels that are still spelled out. Those without any always are.
    private static let spelled: Set<String> = ["DNI", "IA", "CPU", "GPU", "USB", "URL", "UE", "ONG", "AEAT", "API", "IP", "IRPF", "ITV", "UCI", "ADN"]

    private static let abbreviations: [(Pattern, String)] = [
        (Pattern(#"\bDra\.\s?"#), "doctora "), (Pattern(#"\bDr\.\s?"#), "doctor "), (Pattern(#"\bSra\.\s?"#), "señora "),
        (Pattern(#"\bSr\.\s?"#), "señor "), (Pattern(#"\bSrta\.\s?"#), "señorita "), (Pattern(#"\b[Uu]d\.\s?"#), "usted "),
        (Pattern(#"\bEE\.\s?UU\.?"#), "Estados Unidos"), (Pattern(#"\b[Pp]\.\s?ej\."#), "por ejemplo"),
        (Pattern(#"\b[Aa]prox\."#), "aproximadamente"), (Pattern(#"\b[Tt]el\.\s?"#), "teléfono "), (Pattern(#"\b[Aa]vda\.\s?"#), "avenida "),
        (Pattern(#"\betc\."#), "etcétera."), (Pattern(#"\b[Nn]\.?º\s?"#), "número "), (Pattern(#"\ba\.\s?m\."#), "de la mañana"),
        (Pattern(#"\bp\.\s?m\."#), "de la tarde"),
    ]

    private typealias Unit = (one: String, many: String, gender: Gender)
    private static let units: [String: Unit] = [
        "km/h": ("kilómetro por hora", "kilómetros por hora", .masculine), "m/s": ("metro por segundo", "metros por segundo", .masculine),
        "km": ("kilómetro", "kilómetros", .masculine), "cm": ("centímetro", "centímetros", .masculine), "mm": ("milímetro", "milímetros", .masculine),
        "m²": ("metro cuadrado", "metros cuadrados", .masculine), "m2": ("metro cuadrado", "metros cuadrados", .masculine),
        "m³": ("metro cúbico", "metros cúbicos", .masculine), "m": ("metro", "metros", .masculine), "kg": ("kilo", "kilos", .masculine),
        "mg": ("miligramo", "miligramos", .masculine), "g": ("gramo", "gramos", .masculine), "ml": ("mililitro", "mililitros", .masculine),
        "l": ("litro", "litros", .masculine), "kWh": ("kilovatio hora", "kilovatios hora", .masculine), "kW": ("kilovatio", "kilovatios", .masculine),
        "W": ("vatio", "vatios", .masculine), "TB": ("tera", "teras", .masculine), "GB": ("giga", "gigas", .masculine), "MB": ("mega", "megas", .masculine),
        "KB": ("ka", "kas", .masculine), "GHz": ("gigahercio", "gigahercios", .masculine), "MHz": ("megahercio", "megahercios", .masculine),
        "Hz": ("hercio", "hercios", .masculine), "min": ("minuto", "minutos", .masculine), "h": ("hora", "horas", .feminine),
        "s": ("segundo", "segundos", .masculine), "°C": ("grado", "grados", .masculine), "ºC": ("grado", "grados", .masculine), "°": ("grado", "grados", .masculine),
    ]

    private typealias Currency = (one: String, many: String, gender: Gender, cents: String)
    private static let currencies: [String: Currency] = [
        "€": ("euro", "euros", .masculine, "céntimos"), "EUR": ("euro", "euros", .masculine, "céntimos"),
        "$": ("dólar", "dólares", .masculine, "centavos"), "USD": ("dólar", "dólares", .masculine, "centavos"), "£": ("libra", "libras", .feminine, "peniques"),
    ]

    private static func set(_ words: String) -> Set<String> { Set(words.components(separatedBy: " ")) }
    /// Words that follow a number without being what it counts.
    private static let notCounted = set("de del y o u a al en que con por para es son más menos ni pero como hasta desde cada entre sobre según si no se ya la el las los un una")
    private static let masculine = set("día días problema problemas mapa mapas programa programas idioma idiomas tema temas sistema sistemas planeta planetas clima climas poema poemas")
    private static let feminine = set("veces vez partes parte noches noche tardes tarde clases clase llaves llave fotos foto manos mano redes red leyes ley luces luz voces voz frases frase calles calle bases base fases fase series serie imágenes imagen")

    // MARK: - Numbers

    /// An integer in words. `gender` is that of what it counts, or nil for a number on its own.
    public static func words(_ n: Int, _ gender: Gender? = nil) -> String {
        if n < 0 { return "menos " + words(-n, gender) }
        if n >= 1_000_000_000_000 { return digits(String(n)) }
        func one(_ text: String) -> String {
            guard let gender, text.hasSuffix("uno") else { return text }
            let stem = String(text.dropLast(3))
            if gender == .feminine { return stem + "una" }
            return stem == "veinti" ? "veintiún" : stem + "un"
        }
        if n < 30 { return one(small[n]) }
        if n < 100 { return n % 10 == 0 ? tens[n / 10] : "\(tens[n / 10]) y \(one(small[n % 10]))" }
        if n == 100 { return "cien" }
        func rest(_ part: Int) -> String { part == 0 ? "" : " " + words(part, gender) }
        if n < 1000 {
            let text = hundreds[n / 100]
            return (gender == .feminine && text.hasSuffix("os") ? text.dropLast(2) + "as" : text) + rest(n % 100)
        }
        if n < 1_000_000 {
            return (n / 1000 == 1 ? "mil" : words(n / 1000, gender == .feminine ? .feminine : .masculine) + " mil") + rest(n % 1000)
        }
        return (n / 1_000_000 == 1 ? "un millón" : words(n / 1_000_000, .masculine) + " millones") + rest(n % 1_000_000)
    }

    private static func digits(_ text: String) -> String {
        text.compactMap(\.wholeNumberValue).map { small[$0] }.joined(separator: " ")
    }

    /// "1.250,5": its whole part and its decimals, as written.
    private static func parse(_ text: String) -> (whole: Int, decimals: String) {
        let parts = text.replacingOccurrences(of: ".", with: "").components(separatedBy: ",")
        return (Int(parts[0]) ?? 0, parts.count > 1 ? parts[1] : "")
    }

    private static func decimal(_ text: String, _ gender: Gender? = nil) -> String {
        let (whole, decimals) = parse(text)
        if decimals.isEmpty { return words(whole, gender) }
        let zeros = decimals.prefix { $0 == "0" }.count
        let value = Int(decimals) ?? 0
        let tail = value == 0 ? "cero" : String(repeating: "cero ", count: zeros) + words(value)
        return "\(words(whole)) coma \(tail)"
    }

    private static func money(_ amount: String, _ symbol: String, scaled: Bool) -> String {
        guard let currency = currencies[symbol] else { return amount }
        let (whole, decimals) = parse(amount)
        if scaled { return "\(decimal(amount, .masculine)) \(whole == 1 && decimals.isEmpty ? "millón" : "millones") de \(currency.many)" }
        let part = Int((decimals + "00").prefix(2)) ?? 0
        if whole == 0, part > 0 { return "\(words(part, .masculine)) \(currency.cents)" }
        let of = whole >= 1_000_000 && whole % 1_000_000 == 0 ? " de" : ""
        return "\(words(whole, currency.gender))\(of) \(whole == 1 ? currency.one : currency.many)" + (part > 0 ? " con \(words(part))" : "")
    }

    private static func time(_ hours: Int, _ minutes: Int) -> String {
        let hour = words(hours, .feminine)
        if minutes == 0 { return hour }
        if hours <= 12, minutes == 15 { return hour + " y cuarto" }
        if hours <= 12, minutes == 30 { return hour + " y media" }
        return "\(hour) \(hours <= 12 ? "y " : minutes < 10 ? "cero " : "")\(words(minutes))"
    }

    private static let feminineEnding = Pattern(#"(as?|i[óo]n(es)?|dad(es)?)$"#)
    private static func gender(of word: String?) -> Gender? {
        guard let word = word?.lowercased(), !notCounted.contains(word) else { return nil }
        if masculine.contains(word) { return .masculine }
        return feminine.contains(word) || feminineEnding.matches(word) ? .feminine : .masculine
    }

    // MARK: - Patterns

    /// A regular expression whose replacement can look at each match: group 0 is all of it, and a group that did not take part is nil.
    struct Pattern: @unchecked Sendable {
        private let regex: NSRegularExpression

        init(_ source: String, caseInsensitive: Bool = false) {
            // The sources are constants of this file, covered by tests.
            regex = try! NSRegularExpression(pattern: source, options: caseInsensitive ? [.caseInsensitive] : [])
        }

        func matches(_ text: String) -> Bool {
            regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) != nil
        }

        func replace(_ text: String, _ body: ([String?]) -> String) -> String {
            var out = ""
            var end = text.startIndex
            for match in regex.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
                guard let range = Range(match.range, in: text) else { continue }
                let groups = (0..<match.numberOfRanges).map { Range(match.range(at: $0), in: text).map { String(text[$0]) } }
                out += text[end..<range.lowerBound] + body(groups)
                end = range.upperBound
            }
            return out + text[end...]
        }

        func replace(_ text: String, with replacement: String) -> String {
            replace(text) { _ in replacement }
        }
    }

    private static func alternatives(_ keys: some Sequence<String>) -> String {
        keys.sorted { $0.count > $1.count }.map { NSRegularExpression.escapedPattern(for: $0) }.joined(separator: "|")
    }

    private static let number = #"\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?"#
    private static let email = Pattern(#"\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b"#)
    private static let address = Pattern(#"\b(?:https?://)?(?:www\.)?((?:[a-z0-9-]+\.)+(?:com|es|org|net|io|dev|ai|app|eu|info|tv|cat))\b(?:/[^\s,;)]*)?"#, caseInsensitive: true)
    private static let date = Pattern(#"\b(\d{1,2})/(\d{1,2})(?:/(\d{4}|\d{2}))?\b(?!/)"#)
    private static let timeRange = Pattern(#"(\d:\d\d)\s?[-–]\s?(?=\d{1,2}:)"#)
    private static let clock = Pattern(#"\b([01]?\d|2[0-4]):([0-5]\d)(?::[0-5]\d)?(?:\s?(?:h|horas)\b)?"#)
    private static let phone = Pattern(#"(\+\d{1,3}\s?)?\b([6-9]\d{2})[ ]?(\d{3}[ ]?\d{3}|\d{2}[ ]?\d{2}[ ]?\d{2})\b(?![.,]?\d)"#)
    private static let minus = Pattern(#"(^|[\s(¿¡«"])[-−](?=\d)"#)
    private static let moneyAfter = Pattern(#"(?<![\d.,])("# + number + #")\s?(M|millones de\s)?\s?("# + alternatives(currencies.keys) + #")(?![A-Za-z])"#)
    private static let moneyBefore = Pattern(#"([$£€])\s?("# + number + ")")
    private static let percent = Pattern("(" + number + #")\s?%"#)
    private static let ordinal = Pattern(#"\b(\d{1,2})(\.)?([ºª])(?=(\s+\p{L})?)"#)
    private static let unit = Pattern(#"(?<![\d.,/])("# + number + #")\s?("# + alternatives(units.keys) + #")(?![\wáéíóúñ²³/])"#)
    private static let version = Pattern(#"\b\d+(?:\.\d+){2,}\b|\b\d+\.(?!\d{3}\b)\d+\b"#)
    private static let thousands = Pattern(#"^\d{1,3}(\.\d{3})+$"#)
    private static let range = Pattern(#"(\d)\s?[-–]\s?(?=\d)"#)
    private static let letterDigit = Pattern(#"(\p{L})(?=\d)"#)
    private static let digitLetter = Pattern(#"(\d)(?=\p{L})"#)
    private static let plain = Pattern(#"(?<![\d.,])("# + number + #")(?=(?:\s+(\p{L}+))?)"#)
    private static let acronym = Pattern(#"\b[A-ZÑ]{2,5}\b"#)
    private static let vowel = Pattern("[AEIOU]")
    private static let symbols = [(" & ", " y "), (" + ", " más "), (" = ", " igual a "), ("y/o", "y o")]

    private static func dotted(_ text: String) -> String {
        text.replacingOccurrences(of: ".", with: " punto ").replacingOccurrences(of: "-", with: " guion ")
    }

    /// The sentence as a voice should read it.
    public static func of(_ text: String) -> String {
        var s = String(String.UnicodeScalarView(text.unicodeScalars.filter { !($0.properties.isEmojiPresentation || $0.value == 0xFE0F) }))
        s = email.replace(s) { dotted($0[0]!.replacingOccurrences(of: "@", with: " arroba ").replacingOccurrences(of: "_", with: " guion bajo ")) }
        s = address.replace(s) { dotted($0[1]!) }
        for (pattern, words) in abbreviations { s = pattern.replace(s, with: words) }
        s = date.replace(s) { g in
            let day = Int(g[1]!)!, month = Int(g[2]!)!
            guard (1...31).contains(day), (1...12).contains(month), g[3] != nil || g[1]!.count + g[2]!.count == 4 else { return g[0]! }
            let year = g[3].map { " de " + words($0.count == 2 ? 2000 + Int($0)! : Int($0)!) } ?? ""
            return "\(words(day)) de \(months[month - 1])\(year)"
        }
        s = timeRange.replace(s) { $0[1]! + " a " }
        s = clock.replace(s) { time(Int($0[1]!)!, Int($0[2]!)!) }
        s = phone.replace(s) { g in
            var groups = g[3]!.components(separatedBy: " ")
            if groups.count == 1 { groups = [String(g[3]!.prefix(3)), String(g[3]!.suffix(3))] }
            let prefix = g[1].map { "más \(words(Int($0.filter(\.isNumber)) ?? 0)), " } ?? ""
            return prefix + ([g[2]!] + groups).map(digits).joined(separator: ", ")
        }
        s = minus.replace(s) { $0[1]! + "menos " }
        s = moneyAfter.replace(s) { money($0[1]!, $0[3]!, scaled: $0[2] != nil) }
        s = moneyBefore.replace(s) { money($0[2]!, $0[1]!, scaled: false) }
        s = percent.replace(s) { decimal($0[1]!) + " por ciento" }
        s = ordinal.replace(s) { g in
            let value = Int(g[1]!)!
            // "33º" alone is a temperature; "2.º" or "2º piso" is a place in a row.
            if g[3] == "º", g[2] == nil, g[4] == nil { return words(value, .masculine) + (value == 1 ? " grado" : " grados") }
            guard (1...ordinals.count).contains(value) else { return words(value) }
            let word = ordinals[value - 1]
            if g[3] == "ª" { return word.dropLast() + "a" }
            return g[4] != nil && (value == 1 || value == 3) ? String(word.dropLast()) : word
        }
        s = unit.replace(s) { g in
            let unit = units[g[2]!]!
            return "\(decimal(g[1]!, unit.gender)) \(g[1] == "1" ? unit.one : unit.many)"
        }
        s = version.replace(s) { g in
            if thousands.matches(g[0]!) { return g[0]! }
            return g[0]!.components(separatedBy: ".").map { $0.count > 1 && $0.hasPrefix("0") ? digits($0) : words(Int($0) ?? 0) }.joined(separator: " punto ")
        }
        s = range.replace(s) { $0[1]! + " a " }
        // "M5", "5G": the letter and the number are read apart.
        s = digitLetter.replace(letterDigit.replace(s) { $0[1]! + " " }) { $0[1]! + " " }
        s = plain.replace(s) { g in g[1]!.count > 1 && g[1]!.hasPrefix("0") && !g[1]!.hasPrefix("0,") ? digits(g[1]!) : decimal(g[1]!, gender(of: g[2])) }
        s = acronym.replace(s) { g in
            guard spelled.contains(g[0]!) || !vowel.matches(g[0]!) else { return g[0]! }
            return g[0]!.compactMap { letters[$0] }.joined(separator: " ")
        }
        for (symbol, word) in symbols { s = s.replacingOccurrences(of: symbol, with: word) }
        return s.filter { !"*_#`~|<>".contains($0) }.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }
}
