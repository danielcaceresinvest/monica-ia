// The liquid orb from the prototype. The macOS app runs it as a Metal shader; here it is back in
// GLSL (WebGL 2), the language it was first written in.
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

interface ModeLook {
  fill: number;
  amp: number;
  fillGain: number;
  ampGain: number;
  swirl: number;
  tilt: number;
  fluid: Vec3;
  deep: Vec3;
  time: number;
}

const RED: Vec3 = [0.886, 0.137, 0.102];
const RED_DEEP: Vec3 = [0.36, 0.05, 0.035];
const PAPER: Vec3 = [0.898, 0.882, 0.843];
const PAPER_DEEP: Vec3 = [0.43, 0.41, 0.37];
const GREY: Vec3 = [0.42, 0.4, 0.37];
const GREY_DEEP: Vec3 = [0.17, 0.165, 0.15];

function look(mode: VoiceState): ModeLook {
  switch (mode) {
    case 'idle':
      return { fill: 0.44, amp: 0.03, fillGain: 0.15, ampGain: 0.05, swirl: 0, tilt: 0, fluid: RED, deep: RED_DEEP, time: 0.6 };
    case 'listening':
      return { fill: 0.3, amp: 0.04, fillGain: 0.45, ampGain: 0.24, swirl: 0, tilt: 0, fluid: PAPER, deep: PAPER_DEEP, time: 1 };
    case 'thinking':
      return { fill: 0.46, amp: 0.05, fillGain: 0, ampGain: 0, swirl: 1, tilt: 0.28, fluid: PAPER, deep: PAPER_DEEP, time: 1 };
    case 'speaking':
      return { fill: 0.3, amp: 0.04, fillGain: 0.5, ampGain: 0.28, swirl: 0, tilt: 0, fluid: RED, deep: RED_DEEP, time: 1 };
    case 'followUp':
      return { fill: 0.28, amp: 0.04, fillGain: 0.35, ampGain: 0.18, swirl: 0, tilt: 0, fluid: RED, deep: RED_DEEP, time: 0.8 };
    case 'offline':
      return { fill: 0.2, amp: 0, fillGain: 0, ampGain: 0, swirl: 0, tilt: 0, fluid: GREY, deep: GREY_DEEP, time: 0.05 };
  }
}

const VERTEX = `#version 300 es
const vec2 corners[4] = vec2[4](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0), vec2(1.0, 1.0));
void main() { gl_Position = vec4(corners[gl_VertexID], 0.0, 1.0); }
`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec4 a; // res.x, res.y, time, level
uniform vec4 b; // fill, amp, swirl, tilt
uniform vec4 c; // viscosity, turbulence, ring, posterize
uniform vec3 fluid;
uniform vec3 deep;
uniform vec3 ink;
out vec4 color;

float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise2(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  float a0 = hash21(i), b0 = hash21(i + vec2(1.0, 0.0)), c0 = hash21(i + vec2(0.0, 1.0)), d0 = hash21(i + vec2(1.0, 1.0));
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(a0, b0, u.x) + (c0 - a0) * u.y * (1.0 - u.x) + (d0 - b0) * u.x * u.y;
}
float fbm(vec2 p) {
  float v = 0.0, amp = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 5; i++) { v += amp * noise2(p); p = m * p; amp *= 0.5; }
  return v;
}
mat2 rot(float an) { float co = cos(an), si = sin(an); return mat2(co, -si, si, co); }

void main() {
  vec2 res = a.xy; float t = a.z; float level = a.w;
  float fill = b.x, amp = b.y, swirl = b.z, tilt = b.w;
  float visc = c.x, turb = c.y, ring = c.z, post = c.w;

  float m = min(res.x, res.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * res) / (0.5 * m);
  float px = 2.0 / m;
  float R = 0.94;
  float r = length(uv);
  float mask = 1.0 - smoothstep(R - px, R + px, r);
  if (mask <= 0.0) { color = vec4(0.0); return; }

  vec2 p = rot(swirl * ((1.25 - r) * 2.4 + t * 0.7)) * uv;
  float x = p.x;
  float wave = 0.55 * sin(x * 3.1 + t * 2.0) + 0.30 * sin(x * 6.7 - t * 3.1) + 0.8 * (fbm(vec2(x * 1.8 + t * 0.35, t * 0.5)) - 0.5);
  float surf = mix(-0.8, 0.6, fill) + amp * wave + tilt * sin(t * 1.3) * x;
  float d = surf - p.y;
  float inside = smoothstep(-px * 1.5, px * 1.5, d);

  float sp = mix(0.45, 0.06, visc);
  float k = 2.0 + 4.0 * turb;
  vec2 q = p * 1.7;
  vec2 w1 = vec2(fbm(q + vec2(0.0, t * sp)), fbm(q + vec2(5.2, 1.3) - vec2(t * sp * 0.8, 0.0)));
  vec2 w2 = vec2(fbm(q + k * w1 + vec2(1.7, 9.2) + t * sp * 1.3), fbm(q + k * w1 + vec2(8.3, 2.8) - t * sp));
  float f = fbm(q + k * (0.7 + level * 0.9) * w2);
  vec3 liquid = mix(deep, fluid, smoothstep(0.28, 0.82, f));
  float men = 1.0 - smoothstep(0.0, 0.035 + amp * 0.25, d);
  liquid = mix(liquid, min(fluid * 1.12 + 0.07, vec3(1.0)), men * 0.6);
  liquid *= 0.78 + 0.26 * smoothstep(-1.0, surf, p.y);

  vec3 air = mix(ink, fluid, 0.06 * fbm(q * 0.8 + t * 0.05));
  float spray = step(0.985 - level * 0.05, noise2(p * 22.0 + vec2(0.0, -t * 1.5))) * smoothstep(0.25, 0.0, -d) * level;
  air = mix(air, fluid, spray * 0.7);

  vec3 col = mix(air, liquid, inside);
  col *= 1.0 - 0.3 * pow(r / R, 4.0);
  float rim = smoothstep(R - px * 3.0, R - px, r);
  col = mix(col, vec3(0.9, 0.88, 0.84), rim * 0.22);
  if (ring > 0.0) {
    float a01 = fract(atan(uv.x, uv.y) / 6.28318);
    float band = smoothstep(R - px * 7.0, R - px * 5.0, r) * (1.0 - smoothstep(R - px * 2.0, R - px * 0.5, r));
    if (a01 < ring) { col = mix(col, vec3(0.886, 0.137, 0.102), band); }
  }
  if (post > 0.5) { col = floor(col * 5.0 + 0.5) / 5.0; }
  color = vec4(col * mask, mask);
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
  private cur: ModeLook = { ...look('offline') };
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
    for (const name of ['a', 'b', 'c', 'fluid', 'deep', 'ink']) this.uniforms[name] = gl.getUniformLocation(program, name);
    gl.uniform3f(this.uniforms.ink, 0.082, 0.078, 0.071);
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
    c.fill += (goal.fill + goal.fillGain * lv - c.fill) * Math.min(1, k * 1.6);
    c.amp += (goal.amp + goal.ampGain * lv - c.amp) * (m.cut ? 1 : 0.2);
    c.swirl += (goal.swirl - c.swirl) * k;
    c.tilt += (goal.tilt - c.tilt) * k;
    c.time += (goal.time - c.time) * k;
    c.fluid = c.fluid.map((v, i) => v + (goal.fluid[i] - v) * k) as Vec3;
    c.deep = c.deep.map((v, i) => v + (goal.deep[i] - v) * k) as Vec3;
    this.clock += dt * c.time * (1 + lv * 0.8);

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
    gl.uniform4f(u.b, c.fill, c.amp, c.swirl, c.tilt);
    gl.uniform4f(u.c, m.viscosity, m.turbulence, m.mode === 'followUp' ? m.ring : 0, m.cut ? 1 : 0);
    gl.uniform3f(u.fluid, ...c.fluid);
    gl.uniform3f(u.deep, ...c.deep);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
}
