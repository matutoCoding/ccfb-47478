/**
 * 自研 WebGL2 纸张渲染器（不使用 Three.js 等库）。
 *
 * 职责：
 * - 全屏背景：普通模式为桌面暖色底；逆光模式为窗光渐变 + 柔和窗棂。
 * - 纸张网格：按相机把毫米坐标投到屏幕；片元着色器程序化生成红宣/蜡光纸
 *   纤维与光泽；用我们自己栅格化的掩膜纹理做裁切（剪缝/刻孔透明）。
 * - 透光模型（自研）：逆光时纸体按材质对窗光做红调透射 + 纤维密度调制，
 *   切口周围有纤维散射暖光，切口本身 discard 露出后方窗光。
 *
 * 折叠映射与掩膜来自 core/，本渲染器只负责「同一份几何」的呈现。
 */
import type { Camera } from './camera';
import type { RasterMask } from '../core/raster';
import type { PaperSpec, Vec2 } from '../core/types';

const GLSL_NOISE = `
float zhHash(vec2 p){
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float zhNoise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f*f*(3.0-2.0*f);
  float a = zhHash(i);
  float b = zhHash(i + vec2(1.0,0.0));
  float c = zhHash(i + vec2(0.0,1.0));
  float d = zhHash(i + vec2(1.0,1.0));
  return mix(mix(a,b,u.x), mix(c,d,u.x), u.y);
}
vec3 zhDesk(vec2 uv){
  vec3 top = vec3(0.945, 0.905, 0.820);
  vec3 bot = vec3(0.855, 0.795, 0.675);
  vec3 c = mix(bot, top, uv.y);
  float vig = smoothstep(1.30, 0.30, length(uv - vec2(0.5)));
  c *= 0.90 + 0.10*vig;
  c += (zhNoise(uv*vec2(260.0, 170.0)) - 0.5) * 0.025;
  return c;
}
vec3 zhWindow(vec2 uv){
  vec3 center = vec3(1.00, 0.975, 0.915);
  vec3 edge   = vec3(0.760, 0.855, 0.955);
  float d = length((uv - vec2(0.5, 0.46)) * vec2(1.08, 1.0));
  vec3 c = mix(center, edge, smoothstep(0.08, 0.90, d));
  // 柔和窗棂
  float vLine = 1.0 - smoothstep(0.0, 0.006, abs(uv.x - 0.5));
  float hLine = 1.0 - smoothstep(0.0, 0.008, abs(uv.y - 0.52));
  float vLine2 = 1.0 - smoothstep(0.0, 0.004, abs(uv.x - 0.24));
  float vLine3 = 1.0 - smoothstep(0.0, 0.004, abs(uv.x - 0.76));
  float frame = vLine*0.16 + hLine*0.14 + (vLine2+vLine3)*0.07;
  c *= 1.0 - clamp(frame, 0.0, 0.35);
  c += vec3(1.0,0.98,0.92) * (1.0 - smoothstep(0.0,0.5,d)) * 0.10;
  return c;
}
`;

const BG_VS = `#version 300 es
void main(){
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p*2.0 - 1.0, 0.0, 1.0);
}`;

const BG_FS = `#version 300 es
precision highp float;
uniform float uBacklight;
uniform vec2 uResolution;
out vec4 outColor;
${GLSL_NOISE}
void main(){
  vec2 uv = gl_FragCoord.xy / uResolution;
  outColor = vec4(uBacklight > 0.5 ? zhWindow(uv) : zhDesk(uv), 1.0);
}`;

const PAPER_VS = `#version 300 es
precision highp float;
in vec2 aPos;
uniform vec2 uScale;
uniform vec2 uOffset;
uniform vec2 uCss;
uniform vec2 uMaskOrigin;
uniform vec2 uMaskSpan;
out vec2 vUv;
out vec2 vScreen;
out vec2 vMm;
void main(){
  vec2 screen = aPos * uScale + uOffset;
  vec2 clip = vec2(screen.x / uCss.x * 2.0 - 1.0, 1.0 - screen.y / uCss.y * 2.0);
  gl_Position = vec4(clip, 0.0, 1.0);
  vUv = (aPos - uMaskOrigin) / uMaskSpan;
  vScreen = clip * 0.5 + 0.5;
  vMm = aPos;
}`;

const PAPER_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec2 vScreen;
in vec2 vMm;
uniform sampler2D uMask;
uniform float uHasMask;
uniform float uBacklight;
uniform float uKind;   // 0=红宣(哑光纤维) 1=蜡光纸(光滑光泽)
uniform vec2 uUvPerMm;
out vec4 outColor;
${GLSL_NOISE}
void main(){
  float m = 1.0;
  if (uHasMask > 0.5) {
    m = texture(uMask, vUv).r;
    if (m < 0.42) discard;
  }
  // 切口邻域采样（8 方向 ~1.4mm），用于边缘阴影与逆光散射
  float cutNear = 0.0;
  if (uHasMask > 0.5) {
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.7853981;
      vec2 off = vec2(cos(a), sin(a)) * 1.5 * uUvPerMm;
      if (texture(uMask, vUv + off).r < 0.5) cutNear += 1.0;
    }
    cutNear /= 8.0;
  }
  // 纸纹：大尺度纤维团 + 细颗粒 + 顺向长纤维
  float fib = zhNoise(vMm * vec2(0.10, 0.55)) * 0.65 + zhNoise(vMm * 1.35) * 0.35;
  float streak = zhNoise(vec2(vMm.x * 0.05, vMm.y * 2.4));
  vec3 xuan = vec3(0.775, 0.100, 0.090);
  vec3 wax  = vec3(0.710, 0.062, 0.070);
  vec3 base = mix(xuan, wax, uKind);
  float amp = mix(0.11, 0.05, uKind);
  vec3 col = base * (0.90 + amp * (fib - 0.5) * 2.0);
  col *= 1.0 + (streak - 0.5) * mix(0.11, 0.035, uKind);
  // 柔和光照（左上偏亮）
  float light = 0.90 + 0.13 * clamp(1.0 - length((vScreen - vec2(0.34, 0.30)) * vec2(1.0, 1.25)), 0.0, 1.0);
  col *= light;
  // 蜡光纸高光
  if (uKind > 0.5) {
    vec3 N = vec3(0.0, 0.0, 1.0);
    vec3 L = normalize(vec3(-0.45, -0.55, 0.75));
    vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
    float spec = pow(max(dot(N, H), 0.0), 48.0) * 0.32;
    float sheen = zhNoise(vMm * vec2(0.02, 0.09));
    col += vec3(1.0, 0.86, 0.80) * spec * (0.55 + 0.45 * sheen);
  }
  if (uBacklight > 0.5) {
    vec3 win = zhWindow(vScreen);
    vec3 tint = mix(vec3(1.00, 0.34, 0.25), vec3(0.96, 0.17, 0.16), uKind);
    float density = 0.80 + 0.38 * (fib - 0.5);
    vec3 transmitted = win * tint * density;
    col = mix(col * 0.50, transmitted, 0.88);
    col += vec3(1.0, 0.55, 0.30) * cutNear * 0.55;          // 刀口纤维散射
    col += vec3(1.0, 0.72, 0.52) * smoothstep(0.42, 0.95, m) * cutNear * 0.18;
  } else {
    col *= 1.0 - cutNear * 0.16;                            // 切口内侧微阴影
  }
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`WebGL shader 编译失败: ${log}\n${src.slice(0, 200)}`);
  }
  return sh;
}

function link(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const p = gl.createProgram()!;
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(`WebGL program 链接失败: ${gl.getProgramInfoLog(p)}`);
  }
  return p;
}

export interface PaperRenderOpts {
  paper: PaperSpec;
  camera: Camera;
  /** 展开纸掩膜；packet 模式传 null */
  mask?: RasterMask | null;
  backlight?: boolean;
  /** 本次绘制的纸形顶点（毫米）与图元模式 */
  geometry: { points: Vec2[]; mode: 'strip' | 'triangles' };
}

export class PaperRenderer {
  readonly gl: WebGL2RenderingContext;
  private bgProg: WebGLProgram;
  private paperProg: WebGLProgram;
  private bgVao: WebGLVertexArrayObject;
  private paperVao: WebGLVertexArrayObject;
  private posBuf: WebGLBuffer;
  private maskTex: WebGLTexture;
  private whiteTex: WebGLTexture;
  private maskVersion = -1;
  private loc: Record<string, WebGLUniformLocation | null> = {};
  private bgLoc: Record<string, WebGLUniformLocation | null> = {};
  private cssW = 1;
  private cssH = 1;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('当前浏览器不支持 WebGL2');
    this.gl = gl;
    this.bgProg = link(gl, BG_VS, BG_FS);
    this.paperProg = link(gl, PAPER_VS, PAPER_FS);
    this.bgVao = gl.createVertexArray()!;
    this.paperVao = gl.createVertexArray()!;
    this.posBuf = gl.createBuffer()!;
    gl.bindVertexArray(this.paperVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    const aPos = gl.getAttribLocation(this.paperProg, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.maskTex = gl.createTexture()!;
    this.whiteTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.whiteTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    for (const n of ['uScale', 'uOffset', 'uCss', 'uMaskOrigin', 'uMaskSpan', 'uMask', 'uHasMask', 'uBacklight', 'uKind', 'uUvPerMm']) {
      this.loc[n] = gl.getUniformLocation(this.paperProg, n);
    }
    for (const n of ['uBacklight', 'uResolution']) {
      this.bgLoc[n] = gl.getUniformLocation(this.bgProg, n);
    }
    this.resize();
  }

  /** 按 CSS 尺寸 × DPR 调整绘图缓冲；返回是否变化 */
  resize(): boolean {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, this.canvas.clientWidth);
    const h = Math.max(1, this.canvas.clientHeight);
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
      this.cssW = w;
      this.cssH = h;
      this.gl.viewport(0, 0, pw, ph);
      return true;
    }
    this.cssW = w;
    this.cssH = h;
    return false;
  }

  /** 上传掩膜（RGBA8，R=G=B=纸掩膜值）；mask 为 null 时用全白纹理 */
  setMask(mask: RasterMask | null) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
    if (!mask) {
      gl.bindTexture(gl.TEXTURE_2D, this.whiteTex);
      return;
    }
    const rgba = new Uint8Array(mask.gw * mask.gh * 4);
    for (let i = 0; i < mask.gw * mask.gh; i++) {
      const v = mask.paper[i];
      rgba[i * 4] = v;
      rgba[i * 4 + 1] = v;
      rgba[i * 4 + 2] = v;
      rgba[i * 4 + 3] = 255;
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, mask.gw, mask.gh, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.maskVersion++;
  }

  render(o: PaperRenderOpts) {
    const gl = this.gl;
    this.resize();
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.clearColor(0.9, 0.87, 0.8, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    // 背景
    gl.useProgram(this.bgProg);
    gl.bindVertexArray(this.bgVao);
    gl.uniform1f(this.bgLoc.uBacklight, o.backlight ? 1 : 0);
    gl.uniform2f(this.bgLoc.uResolution, this.canvas.width, this.canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 纸
    gl.useProgram(this.paperProg);
    gl.bindVertexArray(this.paperVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    const pos = new Float32Array(o.geometry.points.flatMap((p) => [p.x, p.y]));
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);

    const cam = o.camera;
    gl.uniform2f(this.loc.uScale, cam.scale, cam.scale);
    gl.uniform2f(this.loc.uOffset, cam.ox, cam.oy);
    gl.uniform2f(this.loc.uCss, this.cssW, this.cssH);
    gl.uniform1f(this.loc.uBacklight, o.backlight ? 1 : 0);
    gl.uniform1f(this.loc.uKind, o.paper.kind === 'wax-red' ? 1 : 0);

    if (o.mask) {
      const m = o.mask;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
      gl.uniform1i(this.loc.uMask, 0);
      gl.uniform1f(this.loc.uHasMask, 1);
      gl.uniform2f(this.loc.uMaskOrigin, m.ox, m.oy);
      gl.uniform2f(this.loc.uMaskSpan, m.gw * m.cellMm, m.gh * m.cellMm);
      gl.uniform2f(this.loc.uUvPerMm, 1 / (m.gw * m.cellMm), 1 / (m.gh * m.cellMm));
    } else {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.whiteTex);
      gl.uniform1i(this.loc.uMask, 0);
      gl.uniform1f(this.loc.uHasMask, 0);
      gl.uniform2f(this.loc.uMaskOrigin, 0, 0);
      gl.uniform2f(this.loc.uMaskSpan, 1, 1);
      gl.uniform2f(this.loc.uUvPerMm, 1, 1);
    }

    if (o.geometry.mode === 'strip') gl.drawArrays(gl.TRIANGLE_STRIP, 0, o.geometry.points.length);
    else gl.drawArrays(gl.TRIANGLES, 0, o.geometry.points.length);
    gl.bindVertexArray(null);
  }

  dispose() {
    const gl = this.gl;
    const ext = gl.getExtension('WEBGL_lose_context');
    ext?.loseContext();
  }
}

/** 展开纸矩形顶点（TRIANGLE_STRIP 顺序） */
export function sheetQuad(W: number, H: number): Vec2[] {
  return [
    { x: 0, y: 0 },
    { x: 0, y: H },
    { x: W, y: 0 },
    { x: W, y: H },
  ];
}

/** 折叠包纸形顶点 */
export function packetGeometry(map: { packet: { w: number; h: number; shape: 'rect' | 'triangle' } }): { points: Vec2[]; mode: 'strip' | 'triangles' } {
  const { w, h, shape } = map.packet;
  if (shape === 'triangle') {
    return { points: [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: 0, y: h }], mode: 'triangles' };
  }
  return {
    points: [
      { x: 0, y: 0 },
      { x: 0, y: h },
      { x: w, y: 0 },
      { x: w, y: h },
    ],
    mode: 'strip',
  };
}
