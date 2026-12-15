import CoreGraphics

/// Where Mónica appears at the top of the screen.
public enum IslandShape: String, Codable, CaseIterable, Sendable {
    /// Floats a little below the top edge, with every corner round.
    case island
    /// Hangs from the top edge.
    case notch
}

/// What the top edge of a screen is like, and where Mónica goes in it. All in points.
public struct ScreenTop: Equatable, Sendable {
    public enum Cutout: Equatable, Sendable {
        case none
        /// The notch of a MacBook Pro or Air, against the top edge.
        case notch(width: CGFloat, height: CGFloat)
        /// The Dynamic Island of the MacBook Pro with an OLED screen: `gap` below the top edge.
        case island(width: CGFloat, height: CGFloat, gap: CGFloat)
    }

    public let cutout: Cutout

    public init(cutout: Cutout) {
        self.cutout = cutout
    }

    /// Native pixels of the built-in OLED screens (14 and 16 inches), from Apple's specifications. The
    /// MacBook Pros with a notch have 3024 × 1964 and 3456 × 2234.
    private static let oledPanels: Set<[Int]> = [[3024, 1986], [3472, 2266]]

    /// Apple does not publish the island's size. These proportions to the menu bar's height are measured on
    /// its front-facing photographs of the MacBook Pro.
    private static let islandWidth: CGFloat = 1.318
    private static let islandHeight: CGFloat = 0.71
    private static let islandGap: CGFloat = 0.182

    /// - Parameters:
    ///   - panel: native pixels of the built-in screen, or nil for any other.
    ///   - barHeight: height of the strip beside the cutout (`safeAreaInsets.top`), 0 when there is none.
    ///   - cutoutWidth: what the menu bar leaves free in the middle, 0 when unknown.
    ///   - menuBarHeight: used when the system gives no `barHeight`.
    public init(panel: (width: Int, height: Int)?, barHeight: CGFloat, cutoutWidth: CGFloat, menuBarHeight: CGFloat) {
        if let panel, Self.oledPanels.contains([panel.width, panel.height]) {
            let bar = barHeight > 0 ? barHeight : menuBarHeight
            cutout = .island(width: (Self.islandWidth * bar).rounded(), height: (Self.islandHeight * bar).rounded(), gap: (Self.islandGap * bar).rounded())
        } else if barHeight > 0 {
            cutout = .notch(width: cutoutWidth, height: barHeight)
        } else {
            cutout = .none
        }
    }

    /// The shapes to choose from here. Around a Dynamic Island only an island makes sense.
    public var shapes: [IslandShape] {
        if case .island = cutout { return [.island] }
        return [.island, .notch]
    }

    /// The shape to draw: the chosen one if it is possible, else the one that suits the screen.
    public func shape(chosen: IslandShape?) -> IslandShape {
        if let chosen, shapes.contains(chosen) { return chosen }
        if case .notch = cutout { return .notch }
        return .island
    }

    /// How she sits on the screen in one of the shapes.
    public struct Placement: Equatable, Sendable {
        /// Size at rest. Behind a cutout it is a little smaller, so nothing peeks out.
        public var restWidth: CGFloat
        public var restHeight: CGFloat
        /// Distance from the top edge, at rest and open.
        public var restTop: CGFloat
        public var openTop: CGFloat
        /// Height she leaves free for the hardware inside her own shape.
        public var covered: CGFloat
        /// At rest she is not there at all, instead of hiding behind the hardware.
        public var fades: Bool
    }

    /// Space between the top edge, or a notch, and the floating island.
    private static let floatingGap: CGFloat = 8

    public func placement(_ shape: IslandShape) -> Placement {
        switch (cutout, shape) {
        case (.island(let width, let height, let gap), _):
            // The system draws its own things in there, so at rest she leaves it alone.
            return Placement(restWidth: width - 4, restHeight: height - 4, restTop: gap + 2, openTop: gap, covered: height, fades: true)
        case (.notch(let width, let height), .notch):
            return Placement(restWidth: max(40, width - 12), restHeight: max(0, height - 3), restTop: 0, openTop: 0, covered: height, fades: false)
        case (.notch(let width, let height), .island):
            // Out from behind the notch to just below it.
            return Placement(restWidth: max(40, width - 24), restHeight: max(0, height - 6), restTop: 0, openTop: height + Self.floatingGap, covered: 0, fades: false)
        case (.none, .island):
            return Placement(restWidth: 70, restHeight: 22, restTop: Self.floatingGap, openTop: Self.floatingGap, covered: 0, fades: true)
        case (.none, .notch):
            return Placement(restWidth: 120, restHeight: 0, restTop: 0, openTop: 0, covered: 0, fades: false)
        }
    }
}
