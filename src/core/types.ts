/**
 * 剪纸系统核心数据模型
 *
 * 坐标约定（全系统唯一的坐标事实来源）：
 * - 展开纸坐标 `SheetPoint`：单位毫米(mm)，原点在整张纸左上角，x 向右、y 向下。
 * - 折叠包坐标 `PacketPoint`：单位毫米(mm)，原点在折叠后纸包可视矩形左上角，
 *   x 向右、y 向下；米字折的纸包是直角三角形，范围 u>=0,v>=0,u+v<=L。
 * - 所有剪线/刻孔路径都只保存在「折叠包坐标」中；展开图、断连检查、
 *   WebGL 渲染、SVG 导出全部通过 fold.ts 的同一组仿射变换映射到展开坐标，
 *   从根本上保证「折叠剪线 ↔ 展开图案」一一对应、不错位。
 */

/** 二维点（毫米） */
export interface Vec2 {
  x: number;
  y: number;
}

/** 纸张材质 */
export type PaperKind = 'xuan-red' | 'wax-red';

/** 纸张规格：宽 W、高 H，单位 mm */
export interface PaperSpec {
  kind: PaperKind;
  /** 纸宽 mm */
  widthMm: number;
  /** 纸高 mm */
  heightMm: number;
}

/** 折法种类：对折 / 三折 / 米字折 */
export type FoldKind = 'half' | 'third' | 'mi';

/**
 * 折法规格。
 * - half / third：axis 表示折叠方向，'v' = 沿竖直折线（宽度方向等分），
 *   'h' = 沿水平折线（高度方向等分）。
 * - mi：米字折必须使用正方形纸，构建 FoldMap 时取 S = min(W,H) 并居中；
 *   UI 选择米字折时会把纸张同步为正方形。
 */
export interface FoldSpec {
  kind: FoldKind;
  axis?: 'v' | 'h';
}

/** 剪线工具：cut=开放剪线（剪刀走刀的缝隙）；hole=刻孔（闭合环，内部整块剔除） */
export type CutTool = 'cut' | 'hole';

/**
 * 一条剪/刻路径，坐标为折叠包坐标。
 * points 为折线顶点（已做平滑/抽稀）；hole 路径语义上必须闭合。
 */
export interface CutPath {
  id: string;
  tool: CutTool;
  /** 折叠包坐标顶点 */
  points: Vec2[];
  /** 是否闭合（刻孔为 true；剪线一般 false） */
  closed: boolean;
  /** 刀缝宽度 mm（剪线/刻线的物理切口宽度，参与栅格化与断连分析） */
  kerfMm: number;
  /** 备注名 */
  name?: string;
}

/** 一件剪纸作品（IndexedDB 记录） */
export interface Artwork {
  id: string;
  name: string;
  paper: PaperSpec;
  fold: FoldSpec;
  paths: CutPath[];
  createdAt: number;
  updatedAt: number;
  /** seed = 内置测试作品；user = 用户作品 */
  origin: 'seed' | 'user';
  /** 教学/分类标签 */
  tags: string[];
  /** 作品说明 */
  note?: string;
  /** 种子作品的预期检查结论（仅用于引擎自检，不参与 UI 判定） */
  expect?: SeedExpectation;
}

/** 种子作品在自检中的预期（宽松下界，避免栅格参数微调导致脆弱断言） */
export interface SeedExpectation {
  /** 至少检出的断开碎片数（不含主纸体） */
  minFragments?: number;
  /** 至少检出的细连接数 */
  minNecks?: number;
  /** 至少检出的镂空孔数 */
  minHoles?: number;
  /** 至少检出的路径级问题数 */
  minIssues?: number;
  /** 期望整体判定级别 */
  verdict?: 'ok' | 'warning' | 'danger';
}

/** 仿射变换 p' = (a*x + b*y + tx, c*x + d*y + ty) */
export interface Affine2 {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

/** 矩形 */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 展开后的一条路径副本（某一层），坐标为展开纸坐标 */
export interface UnfoldedPath {
  /** 来源路径 id */
  pathId: string;
  tool: CutTool;
  closed: boolean;
  kerfMm: number;
  /** 层序号（0..layerCount-1），对应 FoldMap.transforms */
  layer: number;
  /** 展开坐标顶点 */
  points: Vec2[];
}

/** 折叠映射结果：折叠包 → 展开纸 的全部层变换 */
export interface FoldMap {
  kind: FoldKind;
  axis: 'v' | 'h';
  /** 展开纸尺寸（米字折为居中的正方形 S×S） */
  sheetW: number;
  sheetH: number;
  /** 实际参与折叠的正方形边长（仅 mi），米字折时 paper 可能更大 */
  foldSquare?: number;
  /** 折叠包外形 */
  packet: {
    w: number;
    h: number;
    /** rect=矩形纸包；triangle=米字折直角三角形（u>=0,v>=0,u+v<=w） */
    shape: 'rect' | 'triangle';
  };
  /** 每层一个仿射变换：折叠包坐标 → 展开纸坐标；长度 = 层数 */
  transforms: Affine2[];
  /** 展开纸上的折痕线段（用于教学图与预览辅助线） */
  creases: { x1: number; y1: number; x2: number; y2: number }[];
  /** 折叠包内的折痕/边界引导线（编辑器叠加层用） */
  packetGuides: { x1: number; y1: number; x2: number; y2: number; kind: 'crease' | 'edge' }[];
  /** 层数 */
  layerCount: number;
  /** 对称方式描述（UI 文案） */
  symmetryLabel: string;
}

/** 断连检查参数 */
export interface CheckOptions {
  /** 分析栅格的目标长边像素数（越大越精细，越慢） */
  maxGridPx?: number;
  /** 细桥检测专用粗栅格长边像素数（抑制节点毛刺，默认 560） */
  neckGridPx?: number;
  /** 刀缝宽度 mm（默认取路径自身 kerf，此值为兜底） */
  defaultKerfMm?: number;
  /** 细连接阈值：纸桥全宽小于该值(mm)即判为偏细，默认 2.0 */
  thinWidthMm?: number;
  /** 危险细连接阈值 mm，默认 0.9 */
  dangerWidthMm?: number;
  /** 小于该面积(mm²)的纸连通域视为栅格噪声直接忽略（默认 1.0） */
  minFragmentAreaMm2?: number;
  /** 小于该面积(mm²)的碎片仍报告但归为 debris（默认 12） */
  debrisAreaMm2?: number;
}

/** 断开碎片 */
export interface FragmentInfo {
  id: number;
  /** 连通域面积 mm² */
  areaMm2: number;
  bbox: Rect;
  centroid: Vec2;
  /** 是否为极小碎屑 */
  debris: boolean;
}

/** 细连接（窄纸桥） */
export interface NeckInfo {
  id: number;
  /** 最窄点（展开坐标 mm） */
  x: number;
  y: number;
  /** 实测桥宽 mm（距离场最小值的两倍） */
  widthMm: number;
  severity: 'danger' | 'thin';
  /** 该细带连接的厚核连通域数量（>=2 才是连接） */
  cores: number;
}

/** 镂空孔（被切除的封闭背景域） */
export interface HoleInfo {
  id: number;
  areaMm2: number;
  bbox: Rect;
  centroid: Vec2;
}

/** 路径级问题 */
export interface PathIssue {
  pathId: string;
  name: string;
  level: 'error' | 'warning';
  code: 'hole-not-closed' | 'empty-path' | 'out-of-packet' | 'self-intersect';
  message: string;
}

/** 完整检查报告 */
export interface CheckReport {
  gridW: number;
  gridH: number;
  pxMm: number;
  /** 纸的连通域总数 */
  paperComponents: number;
  /** 主纸体面积 mm²（最大连通域） */
  mainAreaMm2: number;
  /** 纸面总面积 mm² */
  paperAreaMm2: number;
  fragments: FragmentInfo[];
  necks: NeckInfo[];
  holes: HoleInfo[];
  issues: PathIssue[];
  /** 剪线总长 mm（展开后所有层合计） */
  cutLengthMm: number;
  verdict: 'ok' | 'warning' | 'danger';
  /** 用于叠加渲染的内部栅格标签（与 mask 同分辨率，始终提供） */
  overlay: CheckOverlay;
}

/** 检查叠加层栅格数据（与 mask 同分辨率） */
export interface CheckOverlay {
  /** 每个纸像素的连通域标签（0=背景/切除） */
  labels: Uint32Array;
  /** 碎片标签 id 列表（对应 FragmentInfo.id 即 label 值） */
  fragmentLabels: number[];
  /** 细连接带像素标记：1=danger 2=thin */
  neckMask: Uint8Array;
  /** 孔域标签图（0=非孔背景） */
  holeLabels: Uint32Array;
}
