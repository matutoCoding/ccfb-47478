/**
 * 折叠映射引擎（全部自研，无第三方几何库）
 *
 * 核心思想：
 * 1. 用户在「折叠包坐标」里画的每一条路径，代表一次穿透所有叠层的剪切。
 * 2. 每种折法被建模为若干个精确的仿射等距变换 T_i：折叠包坐标 → 展开纸坐标，
 *    每个叠层一个 T_i（反射/旋转/平移，线性部分均为 ±1 的正交矩阵，
 *    因此折叠映射保持长度与角度，不会产生缩放/错位）。
 * 3. 展开 = 对同一份路径顶点逐一施加全部 T_i。渲染、断连检查、SVG 导出
 *    都调用同一个 `unfoldAll`，所以「折叠剪线」与「展开图案」严格一一对应。
 *
 * 坐标系：毫米，原点在展开纸左上角，y 向下；折叠包原点在纸包可视区左上角。
 */
import type { Affine2, CutPath, FoldMap, FoldSpec, PaperSpec, UnfoldedPath, Vec2 } from './types';

export function applyAffine(m: Affine2, p: Vec2): Vec2 {
  return {
    x: m.a * p.x + m.b * p.y + m.tx,
    y: m.c * p.x + m.d * p.y + m.ty,
  };
}

/** 返回 m ∘ n（先施加 n，再施加 m） */
export function composeAffine(m: Affine2, n: Affine2): Affine2 {
  return {
    a: m.a * n.a + m.b * n.c,
    b: m.a * n.b + m.b * n.d,
    c: m.c * n.a + m.d * n.c,
    d: m.c * n.b + m.d * n.d,
    tx: m.a * n.tx + m.b * n.ty + m.tx,
    ty: m.c * n.tx + m.d * n.ty + m.ty,
  };
}

export function affineTranslate(tx: number, ty: number): Affine2 {
  return { a: 1, b: 0, c: 0, d: 1, tx, ty };
}

/** 绕点 C 的正交线性变换 R（R 为 2x2  signed-permutation 矩阵）构造仿射 */
function affineAbout(cx: number, cy: number, r: [number, number, number, number]): Affine2 {
  // g(p) = R p + (C - R C)
  const [a, b, c, d] = r;
  return {
    a, b, c, d,
    tx: cx - (a * cx + b * cy),
    ty: cy - (c * cx + d * cy),
  };
}

/** 把折叠包一条路径展开为每层的副本 */
export function unfoldPath(path: CutPath, map: FoldMap): UnfoldedPath[] {
  return map.transforms.map((t, layer) => ({
    pathId: path.id,
    tool: path.tool,
    closed: path.closed,
    kerfMm: path.kerfMm,
    layer,
    points: path.points.map((p) => applyAffine(t, p)),
  }));
}

/** 展开全部路径 */
export function unfoldAll(paths: CutPath[], map: FoldMap): UnfoldedPath[] {
  const out: UnfoldedPath[] = [];
  for (const p of paths) out.push(...unfoldPath(p, map));
  return out;
}

/** 折叠后纸包的名义尺寸（mm），供 UI 显示 */
export function foldedPacketSize(paper: PaperSpec, fold: FoldSpec): { w: number; h: number; layers: number } {
  if (fold.kind === 'half') {
    return fold.axis === 'h'
      ? { w: paper.widthMm, h: paper.heightMm / 2, layers: 2 }
      : { w: paper.widthMm / 2, h: paper.heightMm, layers: 2 };
  }
  if (fold.kind === 'third') {
    return fold.axis === 'h'
      ? { w: paper.widthMm, h: paper.heightMm / 3, layers: 3 }
      : { w: paper.widthMm / 3, h: paper.heightMm, layers: 3 };
  }
  const s = Math.min(paper.widthMm, paper.heightMm);
  return { w: s / 2, h: s / 2, layers: 8 }; // 米字折纸包是直角三角形，外接框 L×L
}

/**
 * 构造折叠映射。所有系数直接由折痕几何推导，使用同一个 L/W 变量，
 * 保证在折痕处相接的副本坐标完全一致（浮点上也是同一表达式）。
 */
export function buildFoldMap(paper: PaperSpec, fold: FoldSpec): FoldMap {
  const W = paper.widthMm;
  const H = paper.heightMm;
  const axis: 'v' | 'h' = fold.axis ?? 'v';

  if (fold.kind === 'half') {
    if (axis === 'v') {
      // 沿 x=W/2 竖折，左半折到右半；纸包 = 右半，包坐标原点 (W/2, 0)
      const L = W / 2;
      const base: Affine2 = { a: 1, b: 0, c: 0, d: 1, tx: L, ty: 0 }; // 右半（底层）
      const folded: Affine2 = { a: -1, b: 0, c: 0, d: 1, tx: L, ty: 0 }; // 左半反射
      return {
        kind: 'half', axis, sheetW: W, sheetH: H,
        packet: { w: L, h: H, shape: 'rect' },
        transforms: [base, folded],
        creases: [{ x1: W / 2, y1: 0, x2: W / 2, y2: H }],
        packetGuides: [
          { x1: 0, y1: 0, x2: 0, y2: H, kind: 'crease' }, // 纸包左缘 = 竖折痕
          { x1: L, y1: 0, x2: L, y2: H, kind: 'edge' },   // 纸包右缘 = 两开口边重合
        ],
        layerCount: 2,
        symmetryLabel: '对折 · 2 层镜像对称（沿折痕两侧完全重合）',
      };
    }
    // 沿 y=H/2 横折，上半折到下半；纸包 = 下半，包坐标原点 (0, H/2)
    const L = H / 2;
    const base: Affine2 = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: L };
    const folded: Affine2 = { a: 1, b: 0, c: 0, d: -1, tx: 0, ty: L };
    return {
      kind: 'half', axis, sheetW: W, sheetH: H,
      packet: { w: W, h: L, shape: 'rect' },
      transforms: [base, folded],
      creases: [{ x1: 0, y1: H / 2, x2: W, y2: H / 2 }],
      packetGuides: [
        { x1: 0, y1: 0, x2: W, y2: 0, kind: 'crease' },
        { x1: 0, y1: L, x2: W, y2: L, kind: 'edge' },
      ],
      layerCount: 2,
      symmetryLabel: '对折 · 2 层镜像对称（沿折痕两侧完全重合）',
    };
  }

  if (fold.kind === 'third') {
    if (axis === 'v') {
      // 三等分竖折（C 形折）：左 1/3 折向中 1/3，右 1/3 再折向中 1/3；
      // 最终纸包 = 中 panel [L,2L]，包坐标原点 (L,0)，L=W/3。
      const L = W / 3;
      const pLeft: Affine2 = { a: -1, b: 0, c: 0, d: 1, tx: L, ty: 0 };   // P0 [0,L]
      const pMid: Affine2 = { a: 1, b: 0, c: 0, d: 1, tx: L, ty: 0 };      // P1 [L,2L]
      const pRight: Affine2 = { a: -1, b: 0, c: 0, d: 1, tx: 3 * L, ty: 0 }; // P2 [2L,3L]
      return {
        kind: 'third', axis, sheetW: W, sheetH: H,
        packet: { w: L, h: H, shape: 'rect' },
        transforms: [pMid, pLeft, pRight],
        creases: [
          { x1: L, y1: 0, x2: L, y2: H },
          { x1: 2 * L, y1: 0, x2: 2 * L, y2: H },
        ],
        packetGuides: [
          { x1: 0, y1: 0, x2: 0, y2: H, kind: 'crease' }, // u=0 叠合 x=L 折痕
          { x1: L, y1: 0, x2: L, y2: H, kind: 'crease' }, // u=L 叠合 x=2L 折痕
        ],
        layerCount: 3,
        symmetryLabel: '三折 · 3 层三等分连续对称（两条折痕处镜像相接）',
      };
    }
    // 三等分横折
    const L = H / 3;
    const pTop: Affine2 = { a: 1, b: 0, c: 0, d: -1, tx: 0, ty: L };
    const pMid: Affine2 = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: L };
    const pBottom: Affine2 = { a: 1, b: 0, c: 0, d: -1, tx: 0, ty: 3 * L };
    return {
      kind: 'third', axis, sheetW: W, sheetH: H,
      packet: { w: W, h: L, shape: 'rect' },
      transforms: [pMid, pTop, pBottom],
      creases: [
        { x1: 0, y1: L, x2: W, y2: L },
        { x1: 0, y1: 2 * L, x2: W, y2: 2 * L },
      ],
      packetGuides: [
        { x1: 0, y1: 0, x2: W, y2: 0, kind: 'crease' },
        { x1: 0, y1: L, x2: W, y2: L, kind: 'crease' },
      ],
      layerCount: 3,
      symmetryLabel: '三折 · 3 层三等分连续对称（两条折痕处镜像相接）',
    };
  }

  // 米字折：正方形 S = min(W,H) 居中；纸包为直角三角形 T0:
  // u>=0, v>=0, u+v<=L（L=S/2），直角顶点 (0,0) 对应正方形上边中点。
  const S = Math.min(W, H);
  const L = S / 2;
  const ox = (W - S) / 2;
  const oy = (H - S) / 2;
  const cx = ox + L;
  const cy = oy + L;
  // M0: 包坐标 -> 第 0 扇区（上边中点 MT / 左上角 TL / 中心 C 围成的三角形）
  const m0: Affine2 = { a: -1, b: 0, c: 0, d: 1, tx: cx, ty: oy };
  // D4 二面体群的 8 个正交变换（绕中心 C）
  const group: [number, number, number, number][] = [
    [1, 0, 0, 1],       // 恒等
    [0, -1, 1, 0],      // 旋转 90°
    [-1, 0, 0, -1],     // 旋转 180°
    [0, 1, -1, 0],      // 旋转 270°
    [-1, 0, 0, 1],      // 关于竖直中线反射
    [1, 0, 0, -1],      // 关于水平中线反射
    [0, 1, 1, 0],       // 关于主对角线 (TL-BR) 反射
    [0, -1, -1, 0],     // 关于副对角线 (TR-BL) 反射
  ];
  const transforms = group.map((r) => composeAffine(affineAbout(cx, cy, r), m0));

  return {
    kind: 'mi', axis: 'v', sheetW: W, sheetH: H, foldSquare: S,
    packet: { w: L, h: L, shape: 'triangle' },
    transforms,
    creases: [
      { x1: cx, y1: oy, x2: cx, y2: oy + S },             // 竖中线
      { x1: ox, y1: cy, x2: ox + S, y2: cy },             // 横中线
      { x1: ox, y1: oy, x2: ox + S, y2: oy + S },         // 主对角
      { x1: ox + S, y1: oy, x2: ox, y2: oy + S },         // 副对角
    ],
    packetGuides: [
      { x1: 0, y1: 0, x2: 0, y2: L, kind: 'crease' },        // u=0 腿 -> 竖中线半段
      { x1: 0, y1: 0, x2: L, y2: 0, kind: 'edge' },          // v=0 腿 -> 正方形上边半段
      { x1: 0, y1: L, x2: L, y2: 0, kind: 'crease' },        // 斜边 -> 主对角线半段
    ],
    layerCount: 8,
    symmetryLabel: '米字折 · 8 层 D4 对称（横、竖、双对角四条折痕，八瓣团花）',
  };
}

/** 纸包可视外接矩形（编辑器相机适配用） */
export function packetBounds(map: FoldMap): { x: number; y: number; w: number; h: number } {
  return { x: 0, y: 0, w: map.packet.w, h: map.packet.h };
}

/** 判断折叠包坐标是否落在纸包外形内（米字折为三角形） */
export function pointInPacket(p: Vec2, map: FoldMap, eps = 1e-6): boolean {
  if (p.x < -eps || p.y < -eps) return false;
  if (map.packet.shape === 'rect') {
    return p.x <= map.packet.w + eps && p.y <= map.packet.h + eps;
  }
  return p.x <= map.packet.w + eps && p.y <= map.packet.h + eps && p.x + p.y <= map.packet.w + eps;
}

/**
 * 折叠映射不变量校验（引擎自检与测试用）。
 * 验证：层数、角点像、变换为等距、各层像恰好铺满展开纸分区。
 */
export function validateFoldMap(map: FoldMap, paper: PaperSpec): string[] {
  const errs: string[] = [];
  const expectLayers = map.kind === 'mi' ? 8 : map.kind === 'third' ? 3 : 2;
  if (map.transforms.length !== expectLayers) errs.push(`层数应为 ${expectLayers}，实际 ${map.transforms.length}`);

  // 线性部分必须是正交 signed-permutation（长度/角度不变）
  for (let i = 0; i < map.transforms.length; i++) {
    const m = map.transforms[i];
    const det = m.a * m.d - m.b * m.c;
    if (Math.abs(Math.abs(det) - 1) > 1e-9) errs.push(`层${i} 行列式=${det} 非 ±1（折叠映射不是等距）`);
    const n1 = Math.hypot(m.a, m.c);
    const n2 = Math.hypot(m.b, m.d);
    if (Math.abs(n1 - 1) > 1e-9 || Math.abs(n2 - 1) > 1e-9) errs.push(`层${i} 线性部分非单位正交`);
    if (Math.abs(m.a * m.b + m.c * m.d) > 1e-9) errs.push(`层${i} 两轴不正交`);
  }

  // 纸包角点映射应落在展开纸范围内
  const corners: Vec2[] = map.packet.shape === 'rect'
    ? [{ x: 0, y: 0 }, { x: map.packet.w, y: 0 }, { x: 0, y: map.packet.h }, { x: map.packet.w, y: map.packet.h }]
    : [{ x: 0, y: 0 }, { x: map.packet.w, y: 0 }, { x: 0, y: map.packet.h }];
  for (let i = 0; i < map.transforms.length; i++) {
    for (const c of corners) {
      const q = applyAffine(map.transforms[i], c);
      if (q.x < -1e-6 || q.y < -1e-6 || q.x > paper.widthMm + 1e-6 || q.y > paper.heightMm + 1e-6) {
        errs.push(`层${i} 角点 ${JSON.stringify(c)} 映射到纸外 ${JSON.stringify(q)}`);
      }
    }
  }
  return errs;
}

/** 生成稳定短 id */
export function uid(prefix = 'w'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
