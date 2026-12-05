// WebGL2 渲染器(自写,无第三方引擎)。
// 两段式:
//   Pass 1 把纸张外框与全部刀路凸多边形画进离屏 FBO 的镂空掩码(R=纸, G=折痕);
//   Pass 2 全屏片元着色器读取掩码,自写红宣/蜡光材质;逆光模式下镂空区做暖色透射与辉光。

import type { Pt } from '../types';
import type { UnfoldedPiece } from '../core/unfold';

const VERT = `#version 300 es
in vec2 a_pos;
uniform vec2 u_half;
void main() {
  gl_Position = vec4(a_pos / u_half, 0.0, 1.0);
}`;

const MASK_FRAG = `#version 300 es
precision highp float;
uniform vec4 u_color; // xy 通道写入值
out vec4 outColor;
void main() { outColor = u_color; }`;

const SCREEN_VERT = `#version 300 es
precision highp float;
out vec2 v_uv;
void main() {
  vec2 p = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  v_uv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const SCREEN_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_mask;
uniform vec2 u_texel;
uniform int u_backlight;
uniform int u_paper; // 0 红宣 1 蜡光
uniform float u_time;
out vec4 frag;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  vec2 uv = vec2(v_uv.x, 1.0 - v_uv.y);
  float paper = texture(u_mask, uv).r;
  float crease = texture(u_mask, uv).g;

  // 镂空边缘距离(屏幕空间近似),用于辉光与刀口描边
  float edge = 0.0;
  for (int x = -2; x <= 2; x++) {
    for (int y = -2; y <= 2; y++) {
      vec2 o = vec2(float(x), float(y)) * u_texel;
      edge = max(edge, abs(paper - texture(u_mask, uv + o).r));
    }
  }

  // 纸面纤维噪声
  float grain = noise(uv * vec2(420.0, 560.0));
  float fiber = noise(uv * vec2(90.0, 1200.0));
  vec3 redxuan = vec3(0.78, 0.08, 0.07);
  vec3 lazer = vec3(0.92, 0.22, 0.16);
  vec3 base = mix(redxuan, lazer, float(u_paper));
  float sheen = mix(0.10, 0.22, float(u_paper)); // 蜡光纸更亮
  vec3 paperColor = base * (0.82 + 0.22 * grain + sheen * fiber);

  // 逆光:窗外暖光从镂空处透入,向纸面扩散辉光
  vec3 daylight = vec3(1.0, 0.86, 0.55);
  vec3 glow = vec3(0.0);
  if (u_backlight == 1) {
    float g = 0.0;
    for (int i = 1; i <= 12; i++) {
      float t = float(i);
      float acc = 0.0;
      for (int s = 0; s < 8; s++) {
        float ang = 6.28318 * float(s) / 8.0;
        vec2 o = vec2(cos(ang), sin(ang)) * u_texel * t * 1.6;
        acc += texture(u_mask, uv + o).r;
      }
      acc /= 8.0;
      g += (1.0 - acc) * (1.0 / (t * 0.9 + 1.0));
    }
    glow = daylight * g * 0.5;
  }

  vec3 color;
  if (paper > 0.5) {
    color = paperColor + glow * 0.35;
    // 折痕:纸面压痕,逆光时微微透光
    float creaseGlow = u_backlight == 1 ? crease * 0.18 : crease * 0.05;
    color = mix(color, color + daylight * creaseGlow, crease);
    // 刀口暗线
    color = mix(color, base * 0.45, edge * 0.6);
  } else {
    if (u_backlight == 1) {
      float flicker = 0.94 + 0.06 * sin(u_time * 2.2 + uv.y * 18.0);
      color = daylight * flicker + glow;
    } else {
      // 工作台深色衬底
      color = vec3(0.055, 0.05, 0.06) + grain * 0.02;
    }
  }

  // 暗角(贴窗观感)
  vec2 q = v_uv - 0.5;
  float vig = 1.0 - dot(q, q) * (u_backlight == 1 ? 0.9 : 0.4);
  color *= clamp(vig, 0.6, 1.0);

  frag = vec4(color, 1.0);
}`;

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error('着色器编译失败: ' + log);
  }
  return sh;
}

function program(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const p = gl.createProgram()!;
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error('着色器链接失败: ' + gl.getProgramInfoLog(p));
  }
  return p;
}

export interface RenderInput {
  sheet: Pt[];
  /** 刀路镂空凸多边形(纸张坐标 mm) */
  cutPolys: Pt[][];
  /** 折痕线段 */
  foldLines: { a: Pt; b: Pt }[];
  halfW: number;
  halfH: number;
  paper: number;
  backlight: boolean;
}

export class PaperRenderer {
  private gl: WebGL2RenderingContext;
  private maskProg: WebGLProgram;
  private screenProg: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private vbo: WebGLBuffer;
  private fbo: WebGLFramebuffer;
  private maskTex: WebGLTexture;
  private width = 1;
  private height = 1;
  private startTime = performance.now();

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: true, premultipliedAlpha: false });
    if (!gl) throw new Error('当前浏览器不支持 WebGL2');
    this.gl = gl;
    this.maskProg = program(gl, VERT, MASK_FRAG);
    this.screenProg = program(gl, SCREEN_VERT, SCREEN_FRAG);
    this.vao = gl.createVertexArray()!;
    this.vbo = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    const loc = gl.getAttribLocation(this.maskProg, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.fbo = gl.createFramebuffer()!;
    this.maskTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  resize() {
    const gl = this.gl;
    const c = gl.canvas as HTMLCanvasElement;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(2, Math.floor(c.clientWidth * dpr));
    const h = Math.max(2, Math.floor(c.clientHeight * dpr));
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
      this.width = w;
      this.height = h;
      gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.maskTex, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
  }

  private drawPolys(polys: Pt[][], halfW: number, halfH: number, color: [number, number, number, number]) {
    const gl = this.gl;
    gl.useProgram(this.maskProg);
    gl.uniform2f(gl.getUniformLocation(this.maskProg, 'u_half'), halfW, halfH);
    gl.uniform4fv(gl.getUniformLocation(this.maskProg, 'u_color'), color);
    gl.bindVertexArray(this.vao);
    for (const poly of polys) {
      const verts: number[] = [];
      for (const p of poly) verts.push(p.x, p.y);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLE_FAN, 0, poly.length);
    }
  }

  private drawLines(lines: { a: Pt; b: Pt }[], halfW: number, halfH: number) {
    const gl = this.gl;
    gl.useProgram(this.maskProg);
    gl.uniform2f(gl.getUniformLocation(this.maskProg, 'u_half'), halfW, halfH);
    gl.uniform4f(gl.getUniformLocation(this.maskProg, 'u_color'), 0, 1, 0, 1);
    gl.bindVertexArray(this.vao);
    const verts: number[] = [];
    for (const l of lines) verts.push(l.a.x, l.a.y, l.b.x, l.b.y);
    if (!verts.length) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.DYNAMIC_DRAW);
    gl.lineWidth(1.5);
    gl.drawArrays(gl.LINES, 0, lines.length * 2);
  }

  render(input: RenderInput) {
    const gl = this.gl;
    this.resize();

    // Pass 1:镂空掩码。用 colorMask 精确控制通道,避免互相覆盖:
    //   R = 纸张(1)/刀路挖空(0);G = 折痕(1)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    // 纸张外框:只写 R
    gl.colorMask(true, false, false, false);
    this.drawPolys([input.sheet], input.halfW, input.halfH, [1, 0, 0, 1]);

    // 刀路挖空:只把 R 置 0
    gl.colorMask(true, false, false, false);
    this.drawPolys(input.cutPolys, input.halfW, input.halfH, [0, 0, 0, 1]);

    // 折痕:只写 G
    gl.colorMask(false, true, false, false);
    this.drawLines(input.foldLines, input.halfW, input.halfH);
    gl.colorMask(true, true, true, true);

    // Pass 2:材质与透光
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.screenProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
    gl.uniform1i(gl.getUniformLocation(this.screenProg, 'u_mask'), 0);
    gl.uniform2f(gl.getUniformLocation(this.screenProg, 'u_texel'), 1 / this.width, 1 / this.height);
    gl.uniform1i(gl.getUniformLocation(this.screenProg, 'u_backlight'), input.backlight ? 1 : 0);
    gl.uniform1i(gl.getUniformLocation(this.screenProg, 'u_paper'), input.paper);
    gl.uniform1f(gl.getUniformLocation(this.screenProg, 'u_time'), (performance.now() - this.startTime) / 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

export function piecesToPolys(pieces: UnfoldedPiece[]): Pt[][] {
  return pieces.map((p) => p.polygon);
}
