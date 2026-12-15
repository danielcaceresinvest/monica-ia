import MetalKit
import SwiftUI
import VOLMVoiceCore

/// What the light shows. Written on main by the app, read on main by the renderer each frame.
final class LightModel {
    var mode: VoiceState = .offline
    var inputLevel: Double = 0
    var outputLevel: Double = 0
    /// What is left of the time she waits for you, 1 to 0.
    var ring: Double = 0
    var viscosity: Float = 0.45
    var turbulence: Float = 0.55
    var reaction: Double = 1
    var cut = false
}

private struct LightUniforms {
    var a: SIMD4<Float>      // res.x, res.y, time, level
    var s: SIMD4<Float>      // how much of: listening, thinking, speaking, follow-up
    var c: SIMD4<Float>      // offline, time left, movement, posterize
    var d: SIMD4<Float>      // pixels per point, unused
}

/// Mónica's light: no object, the island itself lights up from its lower edge. Ported from the design
/// lab's GLSL to Metal and compiled at runtime (the Command Line Tools ship no offline Metal compiler).
final class LightRenderer: NSObject, MTKViewDelegate {
    /// How much of each state there is, so one eases into the next. Idle is what is left.
    private static let states: [VoiceState] = [.listening, .thinking, .speaking, .followUp, .offline]

    let model: LightModel
    private let queue: MTLCommandQueue
    private let pipeline: MTLRenderPipelineState
    private var level: Double = 0
    private var loggedFirstFrame = false
    private var loggedNoDrawable = false
    private var clock: Double = 0
    private var last = CACurrentMediaTime()
    private var weights: [Float] = [0, 0, 0, 0, 1]

    init?(device: MTLDevice, model: LightModel) {
        self.model = model
        guard let queue = device.makeCommandQueue() else { return nil }
        self.queue = queue
        do {
            let library = try device.makeLibrary(source: Self.shader, options: nil)
            let desc = MTLRenderPipelineDescriptor()
            desc.vertexFunction = library.makeFunction(name: "light_vertex")
            desc.fragmentFunction = library.makeFunction(name: "light_fragment")
            desc.colorAttachments[0].pixelFormat = .bgra8Unorm
            pipeline = try device.makeRenderPipelineState(descriptor: desc)
        } catch {
            Log.write("light shader failed: \(error)")
            return nil
        }
    }

    func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {}

    func draw(in view: MTKView) {
        let now = CACurrentMediaTime()
        let dt = min(0.1, now - last)
        last = now
        let m = model
        // "Movimiento a cortes": 12 frames per second, no easing, posterized colours.
        let fps = m.cut ? 12 : 60
        if view.preferredFramesPerSecond != fps { view.preferredFramesPerSecond = fps }

        var target: Double
        switch m.mode {
        case .listening, .followUp: target = m.inputLevel
        case .speaking: target = m.outputLevel
        case .thinking, .idle, .offline: target = 0
        }
        target = min(1, target * m.reaction)
        level += (target - level) * (target > level ? 0.35 : 0.08)

        let k: Float = m.cut ? 1 : 0.09
        for (i, state) in Self.states.enumerated() {
            weights[i] += ((state == m.mode ? 1 : 0) - weights[i]) * k
        }
        let offline = weights[4]
        // Viscosity slows everything down; 0.45, the default, runs it at about its designed pace.
        clock += dt * (1.35 - 0.75 * Double(m.viscosity)) * (1 - 0.85 * Double(offline))

        let size = view.drawableSize
        guard size.width >= 1, size.height >= 1, view.bounds.width >= 1 else { return }
        guard let pass = view.currentRenderPassDescriptor, let drawable = view.currentDrawable,
              let buffer = queue.makeCommandBuffer(), let encoder = buffer.makeRenderCommandEncoder(descriptor: pass) else {
            if !loggedNoDrawable { loggedNoDrawable = true; Log.write("light: no drawable at \(size)") }
            return
        }
        if !loggedFirstFrame { loggedFirstFrame = true; Log.write("light: first frame \(size)") }
        var u = LightUniforms(
            a: SIMD4(Float(size.width), Float(size.height), Float(clock.truncatingRemainder(dividingBy: 10_000)), Float(level)),
            s: SIMD4(weights[0], weights[1], weights[2], weights[3]),
            c: SIMD4(offline, Float(m.ring), min(1, 0.45 + m.turbulence), m.cut ? 1 : 0),
            d: SIMD4(Float(size.width / view.bounds.width), 0, 0, 0))
        encoder.setRenderPipelineState(pipeline)
        encoder.setFragmentBytes(&u, length: MemoryLayout<LightUniforms>.stride, index: 0)
        encoder.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
        encoder.endEncoding()
        buffer.present(drawable)
        buffer.commit()
    }

    private static let shader = """
    #include <metal_stdlib>
    using namespace metal;

    struct VOut { float4 position [[position]]; };

    vertex VOut light_vertex(uint vid [[vertex_id]]) {
        const float2 corners[4] = { float2(-1.0, -1.0), float2(1.0, -1.0), float2(-1.0, 1.0), float2(1.0, 1.0) };
        VOut out;
        out.position = float4(corners[vid], 0.0, 1.0);
        return out;
    }

    struct Uniforms { float4 a; float4 s; float4 c; float4 d; };

    // Ice when she speaks, silver when you do.
    constant float3 her[3] = { float3(0.498, 0.651, 0.910), float3(0.894, 0.941, 1.000), float3(0.647, 0.714, 0.949) };
    constant float3 you[3] = { float3(0.659, 0.710, 0.769), float3(0.871, 0.902, 0.929), float3(0.549, 0.600, 0.678) };

    // Three tones drifting sideways into each other.
    static float3 tone(float x, float y, float t, constant float3 *p) {
        float k = 0.5 + 0.5 * sin(x * 3.2 + t * 0.5);
        float m = 0.5 + 0.5 * sin(x * 2.2 - t * 0.37 + y * 3.2);
        return mix(mix(p[0], p[1], k * 0.85), p[2], m * 0.55);
    }

    fragment float4 light_fragment(VOut in [[stage_in]], constant Uniforms &u [[buffer(0)]]) {
        float4 s = u.s, c = u.c;
        float t = u.a.z, level = u.a.w;
        float2 px = float2(in.position.x, u.a.y - in.position.y); // from the lower left corner
        float x = 2.0 * px.x / u.a.x - 1.0;
        float y = px.y / u.a.y;
        float idle = clamp(1.0 - s.x - s.y - s.z - s.w - c.x, 0.0, 1.0);

        // How high the light reaches at each point of the edge.
        float middle = exp(-x * x * 2.4);
        float sweep = (x - 0.82 * sin(t * 1.9)) * 2.8;
        float waves = (0.5 + 0.5 * c.z * sin(x * 3.0 + t * 2.1)) * (0.75 + 0.25 * c.z * sin(x * 5.2 - t * 2.7));
        float h = idle * (0.2 + 0.03 * sin(t * 1.3))
            + s.x * (0.14 + (0.1 + 0.7 * level) * middle)
            + s.y * (0.12 + 0.56 * exp(-sweep * sweep))
            + s.z * (0.22 + 0.85 * level * waves)
            + s.w * (0.2 + 0.45 * level * middle)
            + c.x * 0.05;

        float3 f = mix(tone(x, y, t, her), tone(x, y, t, you), clamp(s.x * 0.95 + s.y * 0.45, 0.0, 1.0));
        // Gone before the top of the view, so a loud voice never shows where it ends.
        float3 col = f * exp(-y * 2.6 / max(h, 0.03)) * (1.0 - smoothstep(0.45, 1.0, y));
        // The edge itself shines, and draws in from both sides as her wait for you runs out.
        float left = mix(1.0, 1.0 - smoothstep(c.y - 0.03, c.y + 0.03, abs(x)), s.w);
        col += mix(f, float3(1.0), 0.65) * exp(-px.y / (4.5 * u.d.x)) * min(1.0, h * 2.4) * 0.58 * left;
        col = mix(col, float3(dot(col, float3(0.3, 0.59, 0.11))) * float3(0.62, 0.66, 0.74), c.x);
        if (c.w > 0.5) { col = floor(col * 6.0 + 0.5) / 6.0; }
        // A little noise hides the bands a dark gradient would show.
        else { col += (fract(sin(dot(px, float2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0; }
        col = clamp(col, 0.0, 1.0);
        return float4(col, max(col.r, max(col.g, col.b)));
    }
    """
}

struct LightView: NSViewRepresentable {
    let model: LightModel
    /// Off, it stops drawing and the last frame stays, for the island to fade out with.
    var active = true

    final class Coordinator {
        var renderer: LightRenderer?
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeNSView(context: Context) -> MTKView {
        let device = MTLCreateSystemDefaultDevice()
        let view = MTKView(frame: .zero, device: device)
        view.colorPixelFormat = .bgra8Unorm
        view.clearColor = MTLClearColor(red: 0, green: 0, blue: 0, alpha: 0)
        view.framebufferOnly = true
        view.preferredFramesPerSecond = 60
        view.wantsLayer = true
        view.layer?.isOpaque = false
        view.isPaused = !active
        view.enableSetNeedsDisplay = false
        if let device, let renderer = LightRenderer(device: device, model: model) {
            context.coordinator.renderer = renderer
            view.delegate = renderer
            Log.write("light: view ready on \(device.name)")
        } else {
            Log.write("light: no Metal device or renderer")
        }
        return view
    }

    func updateNSView(_ view: MTKView, context: Context) {
        if view.isPaused == active { view.isPaused = !active }
    }
}
