import Testing
@testable import VOLMVoiceCore

@Suite struct SpokenTextTests {
    /// The same cases are in windows/test/core/spokenText.test.ts.
    static let cases: [(String, String)] = [
        ("Hace 33 grados y la mínima es 19.", "Hace treinta y tres grados y la mínima es diecinueve."),
        ("Son las 17:30.", "Son las diecisiete treinta."),
        ("Quedamos a las 9:15, no a la 1:30.", "Quedamos a las nueve y cuarto, no a la una y media."),
        ("De 9:00 a 14:05 h.", "De nueve a catorce cero cinco."),
        ("Te cuesta 12,50 € al mes.", "Te cuesta doce euros con cincuenta al mes."),
        ("Son 1 €, 0,99 € y 1.250 €.", "Son un euro, noventa y nueve céntimos y mil doscientos cincuenta euros."),
        ("Facturó 2.000.000 € y pagó $5.", "Facturó dos millones de euros y pagó cinco dólares."),
        ("Ha subido un 3,5 %.", "Ha subido un tres coma cinco por ciento."),
        ("El 15 de diciembre de 2026.", "El quince de diciembre de dos mil veintiséis."),
        ("Vence el 01/02/2027.", "Vence el uno de febrero de dos mil veintisiete."),
        ("Llama al 952 123 456.", "Llama al nueve cinco dos, uno dos tres, cuatro cinco seis."),
        ("Llama al +34 612 34 56 78.", "Llama al más treinta y cuatro, seis uno dos, tres cuatro, cinco seis, siete ocho."),
        ("Tienes 21 correos, 1 tarea y 200 personas en la lista.", "Tienes veintiún correos, una tarea y doscientas personas en la lista."),
        ("Faltan 31 días y 21 de ellos son festivos.", "Faltan treinta y un días y veintiuno de ellos son festivos."),
        ("Va a 120 km/h y pesa 1 kg.", "Va a ciento veinte kilómetros por hora y pesa un kilo."),
        ("Hace -3 °C.", "Hace menos tres grados."),
        ("El 2.º piso, la 3ª puerta y el 1º día.", "El segundo piso, la tercera puerta y el primer día."),
        ("Mañana, 28º.", "Mañana, veintiocho grados."),
        ("El Dr. García y la Sra. Ruiz.", "El doctor García y la señora Ruiz."),
        ("Escribe a hola@volm.es o entra en www.volm.es/contacto.", "Escribe a hola arroba volm punto es o entra en volm punto es"),
        ("La versión 0.2.1 va con Node 5.2.", "La versión cero punto dos punto uno va con Node cinco punto dos."),
        ("Trae el DNI y el PDF, IVA incluido.", "Trae el de ene i y el pe de efe, IVA incluido."),
        ("Es un MacBook con M5 y 5G.", "Es un MacBook con M cinco y cinco G."),
        ("De 10-12 invitados.", "De diez a doce invitados."),
        ("¿Lo envío? ¡Hecho! 🎉", "¿Lo envío? ¡Hecho!"),
    ]

    @Test(arguments: cases) func reads(text: String, spoken: String) {
        #expect(SpokenText.of(text) == spoken)
    }

    @Test func counts() {
        #expect([0, 16, 22, 31, 100, 101, 500, 1000, 1999, 21_000, 100_000, 1_000_000, 2_500_000].map { SpokenText.words($0) } == [
            "cero", "dieciséis", "veintidós", "treinta y uno", "cien", "ciento uno", "quinientos", "mil", "mil novecientos noventa y nueve",
            "veintiún mil", "cien mil", "un millón", "dos millones quinientos mil",
        ])
        #expect(SpokenText.words(221, .feminine) == "doscientas veintiuna")
    }

    @Test func leavesPlainSentencesAsTheyAre() {
        let text = "Tienes dos correos importantes: uno de la gestoría y otro de tu cliente de Málaga."
        #expect(SpokenText.of(text) == text)
    }
}
