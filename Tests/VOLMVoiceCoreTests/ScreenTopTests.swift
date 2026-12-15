import CoreGraphics
import Testing
@testable import VOLMVoiceCore

@Suite struct ScreenTopTests {
    /// A 14-inch MacBook Pro with a notch, as macOS reports it.
    let notched = ScreenTop(panel: (3024, 1964), barHeight: 32, cutoutWidth: 185, menuBarHeight: 32)
    let oled = ScreenTop(panel: (3024, 1986), barHeight: 41, cutoutWidth: 60, menuBarHeight: 41)
    let external = ScreenTop(panel: nil, barHeight: 0, cutoutWidth: 0, menuBarHeight: 24)

    @Test func tellsTheScreensApart() {
        #expect(notched.cutout == .notch(width: 185, height: 32))
        #expect(oled.cutout == .island(width: 54, height: 29, gap: 7))
        #expect(ScreenTop(panel: (3472, 2266), barHeight: 0, cutoutWidth: 0, menuBarHeight: 41).cutout == .island(width: 54, height: 29, gap: 7))
        #expect(external.cutout == .none)
    }

    @Test func aRealIslandOnlyTakesAnIsland() {
        #expect(oled.shapes == [.island])
        #expect(oled.shape(chosen: .notch) == .island)
        #expect(notched.shapes == [.island, .notch])
        #expect(notched.shape(chosen: .island) == .island)
    }

    @Test func suitsTheScreenUntilToldOtherwise() {
        #expect(notched.shape(chosen: nil) == .notch)
        #expect(oled.shape(chosen: nil) == .island)
        #expect(external.shape(chosen: nil) == .island)
    }

    @Test func restsBehindTheHardware() {
        let behindNotch = notched.placement(.notch)
        #expect(behindNotch.restWidth < 185 && behindNotch.restHeight < 32 && behindNotch.covered == 32)
        let below = notched.placement(.island)
        #expect(below.restHeight < 32 && below.openTop > 32 && below.covered == 0)
        let around = oled.placement(.island)
        #expect(around.restWidth < 54 && around.restTop + around.restHeight < 7 + 29 && around.openTop == 7 && around.fades)
        #expect(external.placement(.island).fades)
    }
}
