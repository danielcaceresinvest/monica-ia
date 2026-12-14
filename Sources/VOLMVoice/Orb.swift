import MetalKit
import SwiftUI
import VOLMVoiceCore

/// What the orb shows. Written on main by the app, read on main by the renderer each frame.
final class OrbModel {
    var mode: VoiceState = .offline
    var inputLevel: Double = 0
    var outputLevel: Double = 0
    var ring: Double = 0
    var viscosity: Float = 0.45
    var turbulence: Float = 0.55
    var reaction: Double = 1
    var cut = false
}

private struct OrbUniforms {
    var a: SIMD4<Float>      // res.x, res.y, time, level
    var b: SIMD4<Float>      // energy, spin, brightness, halo
    var c: SIMD4<Float>      // ring, posterize, turbulence, unused
    var c1: SIMD4<Float>
    var c2: SIMD4<Float>
    var c3: SIMD4<Float>
    var ringc: SIMD4<Float>
}

/// Per state: a base value plus how much the voice level adds (the `…Gain` fields).
private struct ModeLook {
    var energy: Float, energyGain: Float, spin: Float, bright: Float, brightGain: Float, halo: Float, haloGain: Float, time: Float
    var c1: SIMD3<Float>, c2: SIMD3<Float>, c3: SIMD3<Float>
}

private func rgb(_ hex: UInt32) -> SIMD3<Float> {
    SIMD3(Float((hex >> 16) & 0xFF), Float((hex >> 8) & 0xFF), Float(hex & 0xFF)) / 255
}

/// The drop: a glossy blob of blue light whose outline flows, ported from the design lab's GLSL
/// to Metal and compiled at runtime (the Command Line Tools ship no offline Metal compiler).
final class OrbRenderer: NSObject, MTKViewDelegate {
    // Ocean when she speaks, silver when you do, grey when she is offline.
    private static let her = (rgb(0x2563EB), rgb(0x22B8DB), rgb(0x6872F0))
    private static let you = (rgb(0xA9B4C4), rgb(0xDFE5EE), rgb(0x8D99AE))
    private static let off = (rgb(0x4F5560), rgb(0x626873), rgb(0x454A54))
    private static let ringColor = rgb(0x4A86F5)

    private static func look(_ mode: VoiceState) -> ModeLook {
        func make(_ e: Float, _ eg: Float, _ spin: Float, _ br: Float, _ bg: Float, _ h: Float, _ hg: Float, _ time: Float,
                  _ p: (SIMD3<Float>, SIMD3<Float>, SIMD3<Float>)) -> ModeLook {
            ModeLook(energy: e, energyGain: eg, spin: spin, bright: br, brightGain: bg, halo: h, haloGain: hg, time: time, c1: p.0, c2: p.1, c3: p.2)
        }
        switch mode {
        case .idle: return make(0.15, 0.1, 0, 0.8, 0.1, 0.45, 0.2, 0.35, her)
        case .listening: return make(0.25, 0.8, 0, 0.85, 0.2, 0.4, 0.5, 0.8, you)
        case .thinking: return make(0.4, 0, 1, 0.9, 0, 0.55, 0, 1, you)
        case .speaking: return make(0.3, 0.9, 0, 0.92, 0.2, 0.6, 0.5, 1, her)
        case .followUp: return make(0.25, 0.6, 0, 0.9, 0.15, 0.5, 0.3, 0.7, her)
        case .offline: return make(0.05, 0, 0, 0.45, 0, 0, 0, 0.05, off)
        }
    }

    let model: OrbModel
    private let queue: MTLCommandQueue
    private let pipeline: MTLRenderPipelineState
    private var level: Double = 0
    private var loggedFirstFrame = false
    private var loggedNoDrawable = false
    private var clock: Double = 0
    private var last = CACurrentMediaTime()
    private var cur = OrbRenderer.look(.offline)

    init?(device: MTLDevice, model: OrbModel) {
        self.model = model
        guard let queue = device.makeCommandQueue() else { return nil }
        self.queue = queue
        do {
            let library = try device.makeLibrary(source: Self.shader, options: nil)
            let desc = MTLRenderPipelineDescriptor()
            desc.vertexFunction = library.makeFunction(name: "orb_vertex")
            desc.fragmentFunction = library.makeFunction(name: "orb_fragment")
            desc.colorAttachments[0].pixelFormat = .bgra8Unorm
            pipeline = try device.makeRenderPipelineState(descriptor: desc)
        } catch {
            Log.write("orb shader failed: \(error)")
            return nil
        }
    }

    func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {}

    func draw(in view: MTKView) {
        let now = CACurrentMediaTime()
        let dt = min(0.1, now - last)
        last = now
        let m = model
        let fps = m.cut ? 12 : 60
        if view.preferredFramesPerSecond != fps { view.preferredFramesPerSecond = fps }

        var target: Double
        switch m.mode {
        case .listening, .followUp: target = m.inputLevel
        case .speaking: target = m.outputLevel
        case .thinking: target = 0.08
        case .idle: target = 0.02
        case .offline: target = 0
        }
        target = min(1, target * m.reaction)
        level += (target - level) * (target > level ? 0.35 : 0.08)

        let goal = Self.look(m.mode)
        let k: Float = m.cut ? 1 : 0.06
        let lv = Float(level)
        cur.energy += (goal.energy - cur.energy) * k
        cur.energyGain += (goal.energyGain - cur.energyGain) * k
        cur.spin += (goal.spin - cur.spin) * k
        cur.bright += (goal.bright - cur.bright) * k
        cur.brightGain += (goal.brightGain - cur.brightGain) * k
        cur.halo += (goal.halo - cur.halo) * k
        cur.haloGain += (goal.haloGain - cur.haloGain) * k
        cur.time += (goal.time - cur.time) * k
        cur.c1 += (goal.c1 - cur.c1) * k
        cur.c2 += (goal.c2 - cur.c2) * k
        cur.c3 += (goal.c3 - cur.c3) * k
        // Viscosity slows the whole drop down; 0.45, the default, runs it at about its designed pace.
        let pace = 1.35 - 0.75 * Double(m.viscosity)
        clock += dt * Double(cur.time) * (1 + level * 0.8) * pace

        let pulse: Float = m.mode == .thinking ? 0.88 + 0.12 * Float(sin(now * 3)) : 1
        let size = view.drawableSize
        guard size.width >= 1, size.height >= 1 else { return }
        guard let pass = view.currentRenderPassDescriptor, let drawable = view.currentDrawable,
              let buffer = queue.makeCommandBuffer(), let encoder = buffer.makeRenderCommandEncoder(descriptor: pass) else {
            if !loggedNoDrawable { loggedNoDrawable = true; Log.write("orb: no drawable at \(size)") }
            return
        }
        if !loggedFirstFrame { loggedFirstFrame = true; Log.write("orb: first frame \(size)") }
        var u = OrbUniforms(
            a: SIMD4(Float(size.width), Float(size.height), Float(clock.truncatingRemainder(dividingBy: 10_000)), lv),
            b: SIMD4(min(1, cur.energy + cur.energyGain * lv), cur.spin, (cur.bright + cur.brightGain * lv) * pulse, min(1, cur.halo + cur.haloGain * lv)),
            c: SIMD4(Float(m.mode == .followUp ? m.ring : 0), m.cut ? 1 : 0, m.turbulence, 0),
            c1: SIMD4(cur.c1, 1), c2: SIMD4(cur.c2, 1), c3: SIMD4(cur.c3, 1), ringc: SIMD4(Self.ringColor, 1))
        encoder.setRenderPipelineState(pipeline)
        encoder.setFragmentBytes(&u, length: MemoryLayout<OrbUniforms>.stride, index: 0)
        encoder.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
        encoder.endEncoding()
        buffer.present(drawable)
        buffer.commit()
    }

    private static let shader = """
    #include <metal_stdlib>
    using namespace metal;

    struct VOut { float4 position [[position]]; };

    vertex VOut orb_vertex(uint vid [[vertex_id]]) {
        const float2 corners[4] = { float2(-1.0, -1.0), float2(1.0, -1.0), float2(-1.0, 1.0), float2(1.0, 1.0) };
        VOut out;
        out.position = float4(corners[vid], 0.0, 1.0);
        return out;
    }

    struct Uniforms { float4 a; float4 b; float4 c; float4 c1; float4 c2; float4 c3; float4 ringc; };

    static float2x2 rot(float a) { float c = cos(a), s = sin(a); return float2x2(float2(c, -s), float2(s, c)); }

    // Three soft lights drifting on slow orbits: a mesh gradient with no hard lines.
    static float3 field(float2 p, float t, float en, float warp, float3 c1, float3 c2, float3 c3) {
        p += warp * float2(sin(p.y * 2.3 + t * 0.8), cos(p.x * 2.1 - t * 0.7));
        float m = 0.42 + 0.18 * en;
        float2 o1 = m * float2(cos(t * 0.53), sin(t * 0.71));
        float2 o2 = m * float2(cos(t * 0.61 + 2.1), sin(t * 0.47 + 1.3));
        float2 o3 = m * float2(cos(t * 0.37 + 4.2), sin(t * 0.59 + 3.7));
        float s = 0.2 + 0.1 * en;
        float g1 = exp(-dot(p - o1, p - o1) / s);
        float g2 = exp(-dot(p - o2, p - o2) / (s * 0.85));
        float g3 = exp(-dot(p - o3, p - o3) / (s * 0.7));
        float sum = g1 + g2 + g3;
        float3 hue = (c1 * g1 + c2 * g2 + c3 * g3) / (sum + 1e-3);
        return hue * min(pow(sum, 1.4), 1.1);
    }

    static float smin(float x, float y, float k) { float h = clamp(0.5 + 0.5 * (y - x) / k, 0.0, 1.0); return mix(y, x, h) - k * h * (1.0 - h); }

    // Four blobs melting into each other; the voice pulls them apart.
    static float drop(float2 p, float t, float en, float spread) {
        float sp = spread + 0.16 * en;
        float2 p1 = sp * float2(cos(t * 0.9), sin(t * 1.1));
        float2 p2 = sp * float2(cos(t * 0.7 + 2.0), sin(t * 1.3 + 1.0));
        float2 p3 = sp * float2(cos(t * 1.2 + 4.0), sin(t * 0.8 + 3.0));
        float2 p4 = sp * 1.3 * float2(cos(t * 1.5 + 1.0), sin(t * 1.7 + 5.0));
        float d = length(p - p1) - 0.44;
        d = smin(d, length(p - p2) - 0.4, 0.3);
        d = smin(d, length(p - p3) - 0.38, 0.3);
        d = smin(d, length(p - p4) - 0.3, 0.3);
        return d;
    }

    fragment float4 orb_fragment(VOut in [[stage_in]], constant Uniforms &u [[buffer(0)]]) {
        float2 res = u.a.xy; float t = u.a.z; float level = u.a.w;
        float en = u.b.x, spin = u.b.y, bright = u.b.z, halo = u.b.w;
        float ring = u.c.x, post = u.c.y, turb = u.c.z;
        float3 c1 = u.c1.rgb, c2 = u.c2.rgb, c3 = u.c3.rgb, ringc = u.ringc.rgb;

        float m = min(res.x, res.y);
        float2 uv = float2(in.position.x - 0.5 * res.x, 0.5 * res.y - in.position.y) / (0.5 * m);
        float px = 2.0 / m;
        float warp = mix(0.06, 0.26, turb);
        float spread = mix(0.04, 0.13, turb);
        float fade = 1.0 - smoothstep(0.8, 1.0, length(uv));
        float2 sp = rot(t * 0.1 + spin * t * 0.8) * uv;
        float3 lite = mix(c3, float3(1.0), 0.6);
        float lw = max(0.012, 1.2 * px);
        float a01 = fract(atan2(uv.x, uv.y) / 6.28318);

        float d = drop(uv, t, en, spread);
        float inside = 1.0 - smoothstep(-px, px, d);
        // The outline's normal, and a dome height that grows from the edge inwards: light it like glass.
        float2 h = float2(0.004, 0.0);
        float2 gr = float2(drop(uv + h.xy, t, en, spread) - drop(uv - h.xy, t, en, spread),
                           drop(uv + h.yx, t, en, spread) - drop(uv - h.yx, t, en, spread));
        gr /= max(length(gr), 1e-5);
        float depth = clamp(-d / 0.3, 0.0, 1.0);
        float hgt = sqrt(1.0 - (1.0 - depth) * (1.0 - depth));
        float3 n = normalize(float3(gr * (1.0 - hgt), hgt + 0.05));
        float3 H = normalize(normalize(float3(-0.45, 0.6, 0.75)) + float3(0.0, 0.0, 1.0));
        float nh = max(dot(n, H), 0.0);
        float spec = pow(nh, 60.0) * 0.75 + pow(nh, 10.0) * 0.1;
        float fres = pow(1.0 - n.z, 2.2);
        float3 f = field(sp * 1.25 + n.xy * 0.3, t, en, warp, c1, c2, c3);
        float3 body = c1 * 0.06 + f * (0.55 + 0.35 * hgt) * (0.8 + 0.4 * level);
        body += lite * fres * 0.5 + float3(1.0) * spec;
        body += c2 * 0.2 * smoothstep(0.0, 0.6, -n.y) * (1.0 - hgt);
        if (ring > 0.0 && a01 < ring) { body += ringc * exp(-abs(d + 0.035) / lw) * 0.9; }
        float3 glow = (field(uv, t, en, warp, c1, c2, c3) * 0.7 + c1 * 0.3) * exp(-max(d, 0.0) * 6.0) * halo * 0.55 * fade;

        float3 col = body * inside + glow * (1.0 - inside);
        float alpha = inside + max(glow.r, max(glow.g, glow.b)) * (1.0 - inside);
        col = clamp(col * bright, 0.0, 1.0);
        alpha = clamp(max(alpha * min(bright, 1.0), max(col.r, max(col.g, col.b))), 0.0, 1.0);
        if (post > 0.5) { col = min(floor(col * 5.0 + 0.5) / 5.0, float3(alpha)); }
        return float4(col, alpha);
    }
    """
}

struct OrbView: NSViewRepresentable {
    let model: OrbModel

    final class Coordinator {
        var renderer: OrbRenderer?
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
        view.isPaused = false
        view.enableSetNeedsDisplay = false
        if let device, let renderer = OrbRenderer(device: device, model: model) {
            context.coordinator.renderer = renderer
            view.delegate = renderer
            Log.write("orb: view ready on \(device.name)")
        } else {
            Log.write("orb: no Metal device or renderer")
        }
        return view
    }

    func updateNSView(_ view: MTKView, context: Context) {}
}
