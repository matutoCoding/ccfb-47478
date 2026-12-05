// 剪纸工作室核心数据类型
// 单位:毫米(mm)。纸张坐标系:原点在纸张中心,x 向右,y 向上(数学系)。
// 折叠后(packet)坐标:原点为折叠对称中心,x 沿展开扇区的中线/折痕方向。

export type FoldType = 'half' | 'tri' | 'mi';
export type PaperType = 'redxuan' | 'lazer';
export type ToolType = 'cut' | 'arc' | 'hole';

export interface Pt {
  x: number;
  y: number;
}

/** 剪纸刀线 / 刻孔实体。所有点都存储在【折叠后 packet 坐标系】中 */
export interface CutEntity {
  id: string;
  tool: ToolType;
  /** 主环折线/弧线采样点(弧在交互层生成时即采样为折线,保证几何统一) */
  points: Pt[];
  /** 附加闭合子环(同一条刀路上的同心内环,用于刻出会脱落的孤岛碎片) */
  subLoops: Pt[][];
  /** 闭合:首尾相连形成封闭环 */
  closed: boolean;
  /** 刀路宽度(mm),用于断连/细颈检查与笔画展开 */
  width: number;
  createdAt: number;
}

export interface PaperSpec {
  type: PaperType;
  width: number; // mm
  height: number; // mm
}

export interface FoldConfig {
  type: FoldType;
  /** half 专用:折痕方向 */
  axis: 'vertical' | 'horizontal';
  /** 折层顺序(仅用于展示层数,几何由单元反射决定) */
  layerOrder: number[];
}

export interface Artwork {
  id: string;
  name: string;
  paper: PaperSpec;
  fold: FoldConfig;
  cuts: CutEntity[];
  /** 刻刀默认宽度 mm */
  bladeWidth: number;
  createdAt: number;
  updatedAt: number;
  /** 教学样稿标记 */
  seed?: boolean;
  /** 已知缺陷标签(教学样稿用于演示检查能力) */
  flaw?: 'fragment' | 'thin' | null;
}

export type Severity = 'error' | 'warning' | 'info';

export interface AnalyzeIssue {
  severity: Severity;
  kind: 'fragment' | 'thin-neck' | 'sheet-split' | 'dangling' | 'ok';
  message: string;
  /** 问题位置(展开后的纸张坐标,mm),用于在预览图上标注 */
  positions: Pt[];
  /** 细颈最窄处宽度 mm(仅 thin-neck) */
  minWidth?: number;
}

export interface AnalyzeResult {
  issues: AnalyzeIssue[];
  /** 连通纸张区域数量(>1 即出现断片/分裂) */
  componentCount: number;
  /** 独立碎片(与主体不相连的内部孤岛)数量 */
  fragmentCount: number;
  /** 最小连接宽度 mm */
  minBridgeWidth: number;
}

export interface FoldCell {
  /** 单元序号 */
  index: number;
  /** 该单元在纸张坐标系中的凸多边形 */
  polygon: Pt[];
  /** 纸张坐标 -> 折叠 packet 坐标(等距变换:平移+旋转+反射) */
  toFolded: number[];
  /** 折叠 packet 坐标 -> 纸张坐标(逆变换) */
  fromFolded: number[];
  /** 该单元是否经过镜像反射(决定展开后图案朝向) */
  reflected: boolean;
}

export interface FoldGeometry {
  type: FoldType;
  /** 折叠层数 */
  layerCount: number;
  /** 每个折叠单元 */
  cells: FoldCell[];
  /** 折叠后 packet 在 packet 坐标系中的凸多边形 */
  packetPolygon: Pt[];
  /** 折痕线(纸张坐标系,用于展示与打印) */
  foldLines: { a: Pt; b: Pt }[];
}
