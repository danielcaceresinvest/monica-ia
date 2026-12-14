// The drop: a glossy blob of blue light whose outline flows. The macOS app runs it as a Metal shader;
// here it is in GLSL (WebGL 2), the language the design lab wrote it in.
import type { VoiceState } from '../core';

/** What the orb shows. Written by the page whenever the main process sends new state or levels. */
export interface OrbModel {
  mode: VoiceState;
  inputLevel: number;
  outputLevel: number;
  ring: number;
  viscosity: number;
  turbulence: number;
  reaction: number;
  cut: boolean;
}

export function orbModel(): OrbModel {
  return { mode: 'offline', inputLevel: 0, outputLevel: 0, ring: 0, viscosity: 0.45, turbulence: 0.55, reaction: 1, cut: false };
}

type Vec3 = [number, number, number];

/** Per state: a base value plus how much the voice level adds (the `…Gain` fields). */
interface ModeLook {
  energy: number;
  energyGain: number;
  spin: number;
  bright: number;
  brightGain: number;
  halo: number;
  haloGain: number;
  time: number;
  c1: Vec3;
  c2: Vec3;
  c3: Vec3;
}

const rgb = (hex: number): Vec3 => [((hex >> 16) & 0xff) / 255, ((hex >> 8) & 0xff) / 255, (hex & 0xff) / 255];

// Ocean when she speaks, silver when you do, grey when she is offline.
const HER: [Vec3, Vec3, Vec3] = [rgb(0x2563eb), rgb(0x22b8db), rgb(0x6872f0)];
const YOU: [Vec3, Vec3, Vec3] = [rgb(0xa9b4c4), rgb(0xdfe5ee), rgb(0x8d99ae)];
const OFF: [Vec3, Vec3, Vec3] = [rgb(0x4f5560), rgb(0x626873), rgb(0x454a54)];
const RING = rgb(0x4a86f5);

function make(
  energy: number,
  energyGain: number,
  spin: number,
  bright: number,
  brightGain: number,
  halo: number,
  haloGain: number,
  time: number,
  [c1, c2, c3]: [Vec3, Vec3, Vec3],
): ModeLook {
  return { energy, energyGain, spin, bright, brightGain, halo, haloGain, time, c1, c2, c3 };
}

function look(mode: VoiceState): ModeLook {
  switch (mode) {
    case 'idle':
      return make(0.15, 0.1, 0, 0.8, 0.1, 0.45, 0.2, 0.35, HER);
    case 'listening':
      return make(0.25, 0.8, 0, 0.85, 0.2, 0.4, 0.5, 0.8, YOU);
    case 'thinking':
      return make(0.4, 0, 1, 0.9, 0, 0.55, 0, 1, YOU);
    case 'speaking':
      return make(0.3, 0.9, 0, 0.92, 0.2, 0.6, 0.5, 1, HER);
    case 'followUp':
      return make(0.25, 0.6, 0, 0.9, 0.15, 0.5, 0.3, 0.7, HER);
    case 'offline':
      return make(0.05, 0, 0, 0.45, 0, 0, 0, 0.05, OFF);
  }
}

const NUMS = ['energy', 'energyGain', 'spin', 'bright', 'brightGain', 'halo', 'haloGain', 'time'] as const;
const COLS = ['c1', 'c2', 'c3'] as const;

const VERTEX = `#version 300 es
const vec2 corners[4] = vec2[4](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0), vec2(1.0, 1.0));
void main() { gl_Position = vec4(corners[gl_VertexID], 0.0, 1.0); }
`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec4 a; // res.x, res.y, time, level
uniform vec4 b; // energy, spin, brightness, halo
uniform vec4 c; // ring, posterize, turbulence, unused
uniform vec3 c1;
uniform vec3 c2;
uniform vec3 c3;
uniform vec3 ringc;
out vec4 color;

mat2 rot(float an) { float co = cos(an), si = sin(an); return mat2(co, -si, si, co); }

// Three soft lights drifting on slow orbits: a mesh gradient with no hard lines.
vec3 field(vec2 p, float t, float en, float warp) {
  p += warp * vec2(sin(p.y * 2.3 + t * 0.8), cos(p.x * 2.1 - t * 0.7));
  float m = 0.42 + 0.18 * en;
  vec2 o1 = m * vec2(cos(t * 0.53), sin(t * 0.71));
  vec2 o2 = m * vec2(cos(t * 0.61 + 2.1), sin(t * 0.47 + 1.3));
  vec2 o3 = m * vec2(cos(t * 0.37 + 4.2), sin(t * 0.59 + 3.7));
  float s = 0.2 + 0.1 * en;
  float g1 = exp(-dot(p - o1, p - o1) / s);
  float g2 = exp(-dot(p - o2, p - o2) / (s * 0.85));
  float g3 = exp(-dot(p - o3, p - o3) / (s * 0.7));
  float sum = g1 + g2 + g3;
  vec3 hue = (c1 * g1 + c2 * g2 + c3 * g3) / (sum + 1e-3);
  return hue * min(pow(sum, 1.4), 1.1);
}

float smin(float x, float y, float k) { float h = clamp(0.5 + 0.5 * (y - x) / k, 0.0, 1.0); return mix(y, x, h) - k * h * (1.0 - h); }

// Four blobs melting into each other; the voice pulls them apart.
float drop(vec2 p, float t, float en, float spread) {
  float sp = spread + 0.16 * en;
  vec2 p1 = sp * vec2(cos(t * 0.9), sin(t * 1.1));
  vec2 p2 = sp * vec2(cos(t * 0.7 + 2.0), sin(t * 1.3 + 1.0));
  vec2 p3 = sp * vec2(cos(t * 1.2 + 4.0), sin(t * 0.8 + 3.0));
  vec2 p4 = sp * 1.3 * vec2(cos(t * 1.5 + 1.0), sin(t * 1.7 + 5.0));
  float d = length(p - p1) - 0.44;
  d = smin(d, length(p - p2) - 0.4, 0.3);
  d = smin(d, length(p - p3) - 0.38, 0.3);
  d = smin(d, length(p - p4) - 0.3, 0.3);
  return d;
}

void main() {
  vec2 res = a.xy; float t = a.z; float level = a.w;
  float en = b.x, spin = b.y, bright = b.z, halo = b.w;
  float ring = c.x, post = c.y, turb = c.z;

  float m = min(res.x, res.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * res) / (0.5 * m);
  float px = 2.0 / m;
  float warp = mix(0.06, 0.26, turb);
  float spread = mix(0.04, 0.13, turb);
  float fade = 1.0 - smoothstep(0.8, 1.0, length(uv));
  vec2 sp = rot(t * 0.1 + spin * t * 0.8) * uv;
  vec3 lite = mix(c3, vec3(1.0), 0.6);
  float lw = max(0.012, 1.2 * px);
  float a01 = fract(atan(uv.x, uv.y) / 6.28318);

  float d = drop(uv, t, en, spread);
  float inside = 1.0 - smoothstep(-px, px, d);
  // The outline's normal, and a dome height that grows from the edge inwards: light it like glass.
  vec2 h = vec2(0.004, 0.0);
  vec2 gr = vec2(drop(uv + h.xy, t, en, spread) - drop(uv - h.xy, t, en, spread),
                 drop(uv + h.yx, t, en, spread) - drop(uv - h.yx, t, en, spread));
  gr /= max(length(gr), 1e-5);
  float depth = clamp(-d / 0.3, 0.0, 1.0);
  float hgt = sqrt(1.0 - (1.0 - depth) * (1.0 - depth));
  vec3 n = normalize(vec3(gr * (1.0 - hgt), hgt + 0.05));
  vec3 H = normalize(normalize(vec3(-0.45, 0.6, 0.75)) + vec3(0.0, 0.0, 1.0));
  float nh = max(dot(n, H), 0.0);
  float spec = pow(nh, 60.0) * 0.75 + pow(nh, 10.0) * 0.1;
  float fres = pow(1.0 - n.z, 2.2);
  vec3 f = field(sp * 1.25 + n.xy * 0.3, t, en, warp);
  vec3 body = c1 * 0.06 + f * (0.55 + 0.35 * hgt) * (0.8 + 0.4 * level);
  body += lite * fres * 0.5 + vec3(1.0) * spec;
  body += c2 * 0.2 * smoothstep(0.0, 0.6, -n.y) * (1.0 - hgt);
  if (ring > 0.0 && a01 < ring) { body += ringc * exp(-abs(d + 0.035) / lw) * 0.9; }
  vec3 glow = (field(uv, t, en, warp) * 0.7 + c1 * 0.3) * exp(-max(d, 0.0) * 6.0) * halo * 0.55 * fade;

  vec3 col = body * inside + glow * (1.0 - inside);
  float alpha = inside + max(glow.r, max(glow.g, glow.b)) * (1.0 - inside);
  col = clamp(col * bright, 0.0, 1.0);
  alpha = clamp(max(alpha * min(bright, 1.0), max(col.r, max(col.g, col.b))), 0.0, 1.0);
  if (post > 0.5) { col = min(floor(col * 5.0 + 0.5) / 5.0, vec3(alpha)); }
  color = vec4(col, alpha);
}
`;

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader error');
  return shader;
}

/** Draws the orb on a canvas every animation frame, easing between the looks of each state. */
export class OrbRenderer {
  private gl: WebGL2RenderingContext;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private level = 0;
  private clock = 0;
  private last = performance.now();
  private lastDraw = 0;
  private cur: ModeLook = look('offline');
  private frame = 0;
  running = true;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly model: OrbModel,
  ) {
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false });
    if (!gl) throw new Error('WebGL 2 is not available');
    this.gl = gl;
    const program = gl.createProgram()!;
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'link error');
    gl.useProgram(program);
    gl.bindVertexArray(gl.createVertexArray());
    for (const name of ['a', 'b', 'c', 'c1', 'c2', 'c3', 'ringc']) this.uniforms[name] = gl.getUniformLocation(program, name);
    gl.uniform3f(this.uniforms.ringc, ...RING);
    this.frame = requestAnimationFrame(this.draw);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.frame);
  }

  private draw = (time: number): void => {
    if (!this.running) return;
    this.frame = requestAnimationFrame(this.draw);
    const m = this.model;
    // "Movimiento a cortes": 12 frames per second, no easing, posterized colours.
    if (m.cut && time - this.lastDraw < 1000 / 12) return;
    this.lastDraw = time;
    const dt = Math.min(0.1, (time - this.last) / 1000);
    this.last = time;

    let target: number;
    switch (m.mode) {
      case 'listening':
      case 'followUp':
        target = m.inputLevel;
        break;
      case 'speaking':
        target = m.outputLevel;
        break;
      case 'thinking':
        target = 0.08;
        break;
      case 'idle':
        target = 0.02;
        break;
      case 'offline':
        target = 0;
        break;
    }
    target = Math.min(1, target * m.reaction);
    this.level += (target - this.level) * (target > this.level ? 0.35 : 0.08);

    const goal = look(m.mode);
    const k = m.cut ? 1 : 0.06;
    const lv = this.level;
    const c = this.cur;
    for (const n of NUMS) c[n] += (goal[n] - c[n]) * k;
    for (const n of COLS) c[n] = c[n].map((v, i) => v + (goal[n][i] - v) * k) as Vec3;
    // Viscosity slows the whole drop down; 0.45, the default, runs it at about its designed pace.
    const pace = 1.35 - 0.75 * m.viscosity;
    this.clock += dt * c.time * (1 + lv * 0.8) * pace;
    const pulse = m.mode === 'thinking' ? 0.88 + 0.12 * Math.sin(time / 333) : 1;

    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const gl = this.gl;
    const u = this.uniforms;
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform4f(u.a, w, h, this.clock % 10_000, lv);
    gl.uniform4f(u.b, Math.min(1, c.energy + c.energyGain * lv), c.spin, (c.bright + c.brightGain * lv) * pulse, Math.min(1, c.halo + c.haloGain * lv));
    gl.uniform4f(u.c, m.mode === 'followUp' ? m.ring : 0, m.cut ? 1 : 0, m.turbulence, 0);
    for (const n of COLS) gl.uniform3f(u[n], ...c[n]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
}
