// Mónica's light: no object, the island itself lights up from its lower edge. The macOS app runs it as a
// Metal shader; here it is in GLSL (WebGL 2), the language the design lab wrote it in.
import type { VoiceState } from '../core';

/** What the light shows. Written by the page whenever the main process sends new state or levels. */
export interface LightModel {
  mode: VoiceState;
  inputLevel: number;
  outputLevel: number;
  /** What is left of the time she waits for you, 1 to 0. */
  ring: number;
  viscosity: number;
  turbulence: number;
  reaction: number;
  cut: boolean;
}

export function lightModel(): LightModel {
  return { mode: 'offline', inputLevel: 0, outputLevel: 0, ring: 0, viscosity: 0.45, turbulence: 0.55, reaction: 1, cut: false };
}

type Vec3 = [number, number, number];
const rgb = (hex: number): Vec3 => [((hex >> 16) & 0xff) / 255, ((hex >> 8) & 0xff) / 255, (hex & 0xff) / 255];

// Ice when she speaks, silver when you do, grey when she is offline.
const HER: [Vec3, Vec3, Vec3] = [rgb(0x7fa6e8), rgb(0xe4f0ff), rgb(0xa5b6f2)];
const YOU: [Vec3, Vec3, Vec3] = [rgb(0xa8b5c4), rgb(0xdee6ed), rgb(0x8c99ad)];

/** How much of each state there is, so one eases into the next. Idle is what is left. */
const STATES = ['listening', 'thinking', 'speaking', 'followUp', 'offline'] as const;

const VERTEX = `#version 300 es
const vec2 corners[4] = vec2[4](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0), vec2(1.0, 1.0));
void main() { gl_Position = vec4(corners[gl_VertexID], 0.0, 1.0); }
`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec4 a; // res.x, res.y, time, level
uniform vec4 s; // how much of: listening, thinking, speaking, follow-up
uniform vec4 c; // offline, time left, movement, posterize
uniform float density; // pixels per point
uniform vec3 her[3];
uniform vec3 you[3];
out vec4 color;

// Three tones drifting sideways into each other.
vec3 tone(float x, float y, float t, vec3 p[3]) {
  float k = 0.5 + 0.5 * sin(x * 3.2 + t * 0.5);
  float m = 0.5 + 0.5 * sin(x * 2.2 - t * 0.37 + y * 3.2);
  return mix(mix(p[0], p[1], k * 0.85), p[2], m * 0.55);
}

void main() {
  float t = a.z, level = a.w;
  float x = 2.0 * gl_FragCoord.x / a.x - 1.0;
  float y = gl_FragCoord.y / a.y;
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

  vec3 f = mix(tone(x, y, t, her), tone(x, y, t, you), clamp(s.x * 0.95 + s.y * 0.45, 0.0, 1.0));
  // Gone before the top of the canvas, so a loud voice never shows where it ends.
  vec3 col = f * exp(-y * 2.6 / max(h, 0.03)) * (1.0 - smoothstep(0.45, 1.0, y));
  // The edge itself shines, and draws in from both sides as her wait for you runs out.
  float left = mix(1.0, 1.0 - smoothstep(c.y - 0.03, c.y + 0.03, abs(x)), s.w);
  col += mix(f, vec3(1.0), 0.65) * exp(-gl_FragCoord.y / (4.5 * density)) * min(1.0, h * 2.4) * 0.58 * left;
  col = mix(col, vec3(dot(col, vec3(0.3, 0.59, 0.11))) * vec3(0.62, 0.66, 0.74), c.x);
  if (c.w > 0.5) { col = floor(col * 6.0 + 0.5) / 6.0; }
  // A little noise hides the bands a dark gradient would show.
  else { col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0; }
  col = clamp(col, 0.0, 1.0);
  color = vec4(col, max(col.r, max(col.g, col.b)));
}
`;

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader error');
  return shader;
}

/** Draws the light on a canvas, easing between states. Hidden, it draws nothing at all. */
export class LightRenderer {
  private gl: WebGL2RenderingContext;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private level = 0;
  private clock = 0;
  private last = 0;
  private weights: number[] = STATES.map((s) => Number(s === 'offline'));
  private frame = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly model: LightModel,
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
    for (const name of ['a', 's', 'c', 'density', 'her', 'you']) this.uniforms[name] = gl.getUniformLocation(program, name);
    gl.uniform3fv(this.uniforms.her, HER.flat());
    gl.uniform3fv(this.uniforms.you, YOU.flat());
  }

  /** Starts or stops drawing. Stopped, the last frame stays, for the island to fade out with. */
  set visible(on: boolean) {
    if (on === this.frame > 0) return;
    cancelAnimationFrame(this.frame);
    this.frame = on ? requestAnimationFrame(this.draw) : 0;
  }

  private draw = (time: number): void => {
    this.frame = requestAnimationFrame(this.draw);
    const m = this.model;
    // "Movimiento a cortes": 12 frames per second, no easing, posterized colours.
    if (m.cut && time - this.last < 1000 / 12) return;
    const dt = Math.min(0.1, (time - this.last) / 1000);
    this.last = time;

    const heard = m.mode === 'listening' || m.mode === 'followUp';
    const target = Math.min(1, (heard ? m.inputLevel : m.mode === 'speaking' ? m.outputLevel : 0) * m.reaction);
    this.level += (target - this.level) * (target > this.level ? 0.35 : 0.08);
    const k = m.cut ? 1 : 0.09;
    this.weights = this.weights.map((w, i) => w + (Number(STATES[i] === m.mode) - w) * k);
    const [listening, thinking, speaking, followUp, offline] = this.weights;
    // Viscosity slows everything down; 0.45, the default, runs it at about its designed pace.
    this.clock += dt * (1.35 - 0.75 * m.viscosity) * (1 - 0.85 * offline);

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
    gl.uniform4f(u.a, w, h, this.clock % 10_000, this.level);
    gl.uniform4f(u.s, listening, thinking, speaking, followUp);
    gl.uniform4f(u.c, offline, m.ring, Math.min(1, 0.45 + m.turbulence), m.cut ? 1 : 0);
    gl.uniform1f(u.density, dpr);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
}
