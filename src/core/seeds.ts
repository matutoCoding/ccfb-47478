/**
 * 内置 20 个测试作品（种子数据）。
 *
 * 每个作品都在「折叠包坐标」中手工构造，覆盖：
 * - 三种折法 × 两种纸张（红宣 / 蜡光纸）× 多种尺寸；
 * - 健康的对称团花/窗花/花边（检查应通过，孔间纸桥均留足 ≥3mm）；
 * - 典型学员事故：一刀贯通断成多片、闭合剪线圈留下落瓣、
 *   纸桥过细、刻孔未闭合、米字八圈断瓣等（检查应检出）。
 *
 * expect 字段是引擎自检的宽松断言；UI 判定完全由 checkArtwork 实时计算。
 */
import type { Artwork, FoldSpec, PaperSpec, Vec2 } from './types';
import { arc, circle, ellipse, halfHeart, makePath, petal, polygon } from './geometry';

const XUAN_200: PaperSpec = { kind: 'xuan-red', widthMm: 200, heightMm: 200 };
const XUAN_240: PaperSpec = { kind: 'xuan-red', widthMm: 240, heightMm: 240 };
const XUAN_A4: PaperSpec = { kind: 'xuan-red', widthMm: 210, heightMm: 297 };
const WAX_200: PaperSpec = { kind: 'wax-red', widthMm: 200, heightMm: 200 };
const WAX_A4: PaperSpec = { kind: 'wax-red', widthMm: 210, heightMm: 297 };
const WAX_180: PaperSpec = { kind: 'wax-red', widthMm: 180, heightMm: 180 };

const F_HV: FoldSpec = { kind: 'half', axis: 'v' };
const F_HH: FoldSpec = { kind: 'half', axis: 'h' };
const F_TV: FoldSpec = { kind: 'third', axis: 'v' };
const F_TH: FoldSpec = { kind: 'third', axis: 'h' };
const F_MI: FoldSpec = { kind: 'mi' };

/**  crease 闭合多边形：把半轮廓与折痕边围成闭合刻孔（折后镜像拼成完整镂空） */
function hole(name: string, pts: Vec2[], kerf = 0.5) {
  return makePath('hole', pts, { closed: true, name, kerfMm: kerf });
}
function cut(name: string, pts: Vec2[], opts: { closed?: boolean; kerf?: number } = {}) {
  return makePath('cut', pts, { closed: opts.closed ?? false, name, kerfMm: opts.kerf ?? 0.5 });
}
function hcircle(name: string, cx: number, cy: number, r: number, seg = 40, kerf = 0.5) {
  return hole(name, circle(cx, cy, r, seg), kerf);
}
/** 围绕中心的一圈圆孔（花瓣/珠环），返回路径数组 */
function ringCircles(prefix: string, cx: number, cy: number, ringR: number, petalR: number, n: number, startDeg = 0): Artwork['paths'] {
  const out: Artwork['paths'] = [];
  for (let k = 0; k < n; k++) {
    const a = ((startDeg + (360 / n) * k) * Math.PI) / 180;
    out.push(hcircle(`${prefix}${k + 1}`, cx + Math.cos(a) * ringR, cy + Math.sin(a) * ringR, petalR));
  }
  return out;
}

function work(
  index: number,
  name: string,
  paper: PaperSpec,
  fold: FoldSpec,
  paths: Artwork['paths'],
  tags: string[],
  note: string,
  expect?: Artwork['expect'],
): Artwork {
  const ts = 1733000000000 + index * 1000;
  return {
    id: `seed-${String(index).padStart(2, '0')}`,
    name,
    paper,
    fold,
    paths,
    createdAt: ts,
    updatedAt: ts,
    origin: 'seed',
    tags,
    note,
    expect,
  };
}

export const SEED_WORKS: Artwork[] = [
  // 1 —— 对折竖折 · 红梅报春（健康；枝线止于花簇边缘，孔桥宽松）
  work(1, '红梅报春', XUAN_200, F_HV, [
    cut('梅枝主枝', [{ x: 12, y: 196 }, { x: 24, y: 165 }, { x: 36, y: 135 }, { x: 46, y: 105 }, { x: 55, y: 90 }]),
    cut('梅枝小杈A', [{ x: 36, y: 135 }, { x: 58, y: 124 }, { x: 74, y: 108 }]),
    cut('梅枝小杈B', [{ x: 46, y: 105 }, { x: 34, y: 92 }, { x: 26, y: 74 }]),
    cut('梅枝小杈C', [{ x: 24, y: 165 }, { x: 34, y: 160 }, { x: 40, y: 150 }]),
    hcircle('梅花一·心', 60, 62, 4),
    ...ringCircles('梅花一·瓣', 60, 62, 14, 5, 5),
    hcircle('梅花二·心', 52, 178, 3.5),
    ...ringCircles('梅花二·瓣', 52, 178, 12, 4.5, 5),
    hcircle('花苞A', 78, 150, 5),
    hcircle('花苞B', 74, 192, 4),
    hcircle('花苞C', 16, 112, 4),
  ], ['对折', '红宣', '花卉', '范例'], '竖折后在右半画梅枝与两簇梅花，枝线与花孔保持间距，展开为左右对称的红梅枝。', { verdict: 'ok', minHoles: 28 }),

  // 2 —— 对折竖折 · 蝶舞窗花（蜡光纸，健康；折痕闭合翅孔拼成整蝶）
  work(2, '蝶舞窗花', WAX_200, F_HV, [
    hole('蝶右翅（贴折痕）', [
      { x: 0, y: 70 }, { x: 26, y: 52 }, { x: 52, y: 58 }, { x: 62, y: 84 },
      { x: 58, y: 108 }, { x: 44, y: 126 }, { x: 18, y: 128 }, { x: 0, y: 112 },
    ]),
    hcircle('蝶翅斑上', 34, 84, 6),
    hcircle('蝶翅斑下', 40, 108, 4.5),
    hcircle('蝶翅斑小', 22, 100, 3),
    cut('蝶右触角', [{ x: 2, y: 64 }, { x: 10, y: 56 }, { x: 18, y: 50 }, { x: 26, y: 48 }]),
    cut('蝶身线', [{ x: 2, y: 78 }, { x: 4, y: 100 }, { x: 2, y: 122 }]),
    hcircle('窗角圆点1', 84, 32, 6),
    hcircle('窗角圆点2', 88, 168, 6),
    hcircle('窗角圆点3', 70, 190, 4),
  ], ['对折', '蜡光纸', '动物', '范例'], '翅形刻孔的直边压在折痕上，展开后两半拼成一只完整蝴蝶；蜡光纸逆光更透亮。', { verdict: 'ok', minHoles: 6 }),

  // 3 —— 对折竖折 · 鱼跃清波（健康；鱼身含尾的贴痕整半形）
  work(3, '鱼跃清波', XUAN_200, F_HV, [
    hole('鱼身连尾半形（贴折痕）', [
      { x: 0, y: 64 }, { x: 30, y: 46 }, { x: 26, y: 74 }, { x: 42, y: 82 },
      { x: 52, y: 102 }, { x: 46, y: 126 }, { x: 28, y: 142 }, { x: 0, y: 136 },
    ]),
    hcircle('气泡大', 74, 70, 5),
    hcircle('气泡中', 86, 98, 3.5),
    hcircle('气泡小', 70, 124, 4),
    hcircle('水花点', 82, 150, 4.5),
    cut('水波线1', [{ x: 58, y: 168 }, { x: 72, y: 162 }, { x: 86, y: 168 }, { x: 96, y: 163 }]),
    cut('水波线2', [{ x: 56, y: 182 }, { x: 70, y: 177 }, { x: 84, y: 182 }, { x: 95, y: 178 }]),
  ], ['对折', '红宣', '动物', '鱼', '范例'], '鱼身与尾做成一个贴折痕的半形刻空，展开成整鱼；气泡为独立圆孔。', { verdict: 'ok', minHoles: 7 }),

  // 4 —— 对折横折 · 莲花清韵（健康）
  work(4, '莲花清韵', XUAN_200, F_HH, [
    hole('莲中瓣（贴横折痕）', [{ x: 92, y: 0 }, { x: 96, y: 28 }, { x: 100, y: 70 }, { x: 104, y: 28 }, { x: 108, y: 0 }]),
    hole('莲左瓣（贴横折痕）', [{ x: 52, y: 0 }, { x: 50, y: 26 }, { x: 40, y: 62 }, { x: 58, y: 30 }, { x: 68, y: 0 }]),
    hole('莲右瓣（贴横折痕）', [{ x: 132, y: 0 }, { x: 142, y: 30 }, { x: 160, y: 62 }, { x: 150, y: 26 }, { x: 148, y: 0 }]),
    hole('左荷叶', ellipse(40, 72, 20, 11, 40, -0.3)),
    hole('右荷叶', ellipse(160, 72, 20, 11, 40, 0.3)),
    cut('水纹左', [{ x: 18, y: 92 }, { x: 40, y: 88 }, { x: 62, y: 92 }, { x: 84, y: 88 }]),
    cut('水纹右', [{ x: 116, y: 88 }, { x: 138, y: 92 }, { x: 160, y: 88 }, { x: 182, y: 92 }]),
    hcircle('莲蕾点1', 100, 90, 3),
  ], ['对折', '横折', '红宣', '花卉', '莲花', '范例'], '横折后在纸包下半刻三枚贴痕花瓣与两片荷叶，展开为上下对称的莲花。', { verdict: 'ok', minHoles: 4 }),

  // 5 —— 三折竖折 · 菱花立柱（A4，健康）
  work(5, '菱花立柱', XUAN_A4, F_TV, [
    ...[40, 90, 140, 190, 240].map((y, i) => hole(`菱柱菱花${i + 1}`, polygon(35, y, 12, 4))),
    ...[65, 115, 165, 215, 265].map((y, i) => hcircle(`菱柱圆点${i + 1}`, 35, y, 3.5)),
    hcircle('侧点1', 12, 65, 2.8),
    hcircle('侧点2', 58, 115, 2.8),
    hcircle('侧点3', 12, 165, 2.8),
    hcircle('侧点4', 58, 215, 2.8),
    hcircle('侧点5', 12, 265, 2.8),
    cut('柱顶横线', [{ x: 8, y: 18 }, { x: 62, y: 18 }]),
    cut('柱底横线', [{ x: 8, y: 282 }, { x: 62, y: 282 }]),
  ], ['三折', '竖折', '红宣', '几何', '花边', '范例'], '三等分后一列菱花经三层映射成三列连续菱柱，是三折对称的标准练手作。', { verdict: 'ok', minHoles: 18 }),

  // 6 —— 三折横折 · 百花横带（蜡光 A4，健康；花簇间距放宽）
  work(6, '百花横带', WAX_A4, F_TH, [
    ...[32, 84, 126, 178].flatMap((ux, fi) => {
      const paths: Artwork['paths'] = [hcircle(`横带花${fi + 1}·心`, ux, 49, 4)];
      paths.push(...ringCircles(`横带花${fi + 1}·瓣`, ux, 49, 13, 4, 6));
      return paths;
    }),
    cut('带上沿波线', [{ x: 10, y: 14 }, { x: 60, y: 10 }, { x: 110, y: 14 }, { x: 160, y: 10 }, { x: 200, y: 14 }]),
    cut('带下沿波线', [{ x: 10, y: 86 }, { x: 60, y: 90 }, { x: 110, y: 86 }, { x: 160, y: 90 }, { x: 200, y: 86 }]),
  ], ['三折', '横折', '蜡光纸', '花卉', '花边', '范例'], '纸包内四朵六瓣花，瓣间与花簇间都留足纸桥，三折展开成三行花带。', { verdict: 'ok', minHoles: 24 }),

  // 7 —— 米字折 · 八瓣团花（红宣 240，健康；弧线严格收在三角形内）
  work(7, '八瓣团花', XUAN_240, F_MI, [
    hcircle('团花内环孔', 50, 48, 9),
    hole('团花中心八瓣之一', petal(6, 106, -Math.PI / 4, 24, 6)),
    hcircle('团花外环孔', 82, 22, 7),
    hcircle('团花角点', 24, 84, 5),
    cut('团花细弧A', arc(38, 42, 10, 0.3, 1.2, 14)),
    cut('团花细弧B', arc(30, 30, 11, 3.8, 5.2, 12)),
  ], ['米字折', '红宣', '团花', '范例'], '米字八层：内环圆孔、贴中心的花瓣、外环孔与角点经 D4 映射成完整八瓣团花。', { verdict: 'ok', minHoles: 20 }),

  // 8 —— 米字折 · 雪花（蜡光 180，线剪为主，健康）
  work(8, '六出雪花', WAX_180, F_MI, [
    cut('雪花主臂', [{ x: 4, y: 85 }, { x: 27, y: 32 }], { kerf: 0.6 }),
    cut('雪花支杈1', [{ x: 9, y: 56 }, { x: 21, y: 61 }], { kerf: 0.6 }),
    cut('雪花支杈2', [{ x: 15, y: 43 }, { x: 26, y: 47 }], { kerf: 0.6 }),
  ], ['米字折', '蜡光纸', '雪花', '线剪', '精细例'], '八出雪花臂间靠近中心处纸桥约 2mm，检查器提示偏细；实际制作可把主臂内端再向外移或减小杈长。', { verdict: 'warning', minNecks: 1 }),

  // 9 —— 对折竖折 · 爱心窗花（健康）
  work(9, '爱心窗花', XUAN_200, F_HV, [
    hole('爱心半形（贴折痕）', halfHeart(0, 70, 88)),
    hcircle('爱心旁点1', 82, 60, 5),
    hcircle('爱心旁点2', 88, 100, 4.5),
    hcircle('爱心旁点3', 78, 142, 5),
    hcircle('爱心下点1', 60, 182, 4),
    hcircle('爱心下点2', 30, 186, 3.5),
    cut('爱心上方弧线', arc(40, 40, 24, 0.2, 1.5, 18), { kerf: 0.6 }),
  ], ['对折', '红宣', '爱心', '范例'], '贴折痕剪半心并刻空，展开为完整心形透光孔，周围圆点呼应。', { verdict: 'ok', minHoles: 5 }),

  // 10 —— 对折竖折 · 花果满枝（蜡光，健康）
  work(10, '花果满枝', WAX_200, F_HV, [
    hole('果实半形（贴折痕）', [
      { x: 0, y: 70 }, { x: 30, y: 66 }, { x: 50, y: 84 }, { x: 54, y: 110 },
      { x: 46, y: 138 }, { x: 26, y: 152 }, { x: 0, y: 148 },
    ]),
    hole('果蒂半形（贴折痕）', [{ x: 0, y: 74 }, { x: 14, y: 58 }, { x: 28, y: 70 }, { x: 12, y: 80 }]),
    hcircle('果周圆点1', 80, 66, 5),
    hcircle('果周圆点2', 90, 96, 4),
    hcircle('果周圆点3', 84, 132, 5),
    hcircle('果周圆点4', 66, 166, 4.5),
    hcircle('果周圆点5', 40, 178, 4),
    cut('果枝1', [{ x: 54, y: 112 }, { x: 74, y: 120 }, { x: 92, y: 116 }]),
    cut('果枝2', [{ x: 46, y: 140 }, { x: 66, y: 150 }, { x: 80, y: 168 }]),
    cut('叶剪线', [{ x: 70, y: 118 }, { x: 80, y: 108 }, { x: 90, y: 112 }]),
  ], ['对折', '蜡光纸', '花卉', '果实', '范例'], '贴痕半果刻空成整果，外围圆点与枝线对称展开。', { verdict: 'ok', minHoles: 6 }),

  // 11 —— 三折横折 · 窗棂菱格（A4 红宣，健康）
  work(11, '窗棂菱格', XUAN_A4, F_TH, [
    ...[24, 50, 76].flatMap((vy) =>
      [20, 55, 90, 120, 155, 190].map((ux, i) => hole(`菱格 v${vy}-${i}`, polygon(ux, vy, 8.5, 4))),
    ),
    cut('棂上框', [{ x: 8, y: 6 }, { x: 202, y: 6 }]),
    cut('棂下框', [{ x: 8, y: 93 }, { x: 202, y: 93 }]),
  ], ['三折', '横折', '红宣', '几何', '窗棂', '范例'], '6×3 菱格经三折映射成三排窗棂，孔距均匀，是最稳的三折练习。', { verdict: 'ok', minHoles: 18 }),

  // 12 —— 米字折 · 菱花（红宣 200，健康）
  work(12, '菱花映月', XUAN_200, F_MI, [
    hole('菱花中环', polygon(44, 44, 8.5, 4)),
    hole('菱花中心瓣', petal(4, 92, -Math.PI / 4, 16, 4)),
    hcircle('菱花外环点', 70, 18, 5.5),
    hcircle('菱花楔角点', 14, 66, 4.5),
    cut('菱花短弧', arc(30, 30, 11, 3.8, 5.2, 12), { kerf: 0.6 }),
  ], ['米字折', '红宣', '团花', '菱花', '精细例'], '菱形与中心瓣组成的放射菱花局部纸桥约 1.2mm，检查器标红提示；临摹时可加大瓣间距。', { verdict: 'warning', minNecks: 1, minHoles: 18 }),

  // 13 —— 故障案例：对折竖折，一刀沿纸包纵贯 → 展开两条通顶到底的剪缝，纸断成三片
  work(13, '【故障】平行一刀断', XUAN_200, F_HV, [
    cut('致命纵刀', [{ x: 50, y: 0 }, { x: 50, y: 200 }], { kerf: 1.2 }),
  ], ['对折', '故障案例', '断片'], '剪线平行于折痕且从纸包顶边直贯底边，展开后左右各一条通边缝，整纸断成三截。', { minFragments: 1, verdict: 'danger' }),

  // 14 —— 故障案例：把闭合圆圈当剪线（未刻空）→ 展开两个圆形落瓣
  work(14, '【故障】闭合剪线圈', XUAN_200, F_HV, [
    cut('误画闭合圆（应改用刻孔）', circle(55, 100, 22, 56), { closed: true, kerf: 1.0 }),
  ], ['对折', '故障案例', '落瓣'], '闭合剪线圈只切开刀缝、没有剔除圈内纸，展开后两个圆芯成为独立碎片掉出。', { minFragments: 2, verdict: 'danger' }),

  // 15 —— 风险案例：近贯通横刀，只在纸边留窄桥 → 细连接告警
  work(15, '【风险】一线之桥', XUAN_200, F_HV, [
    cut('近断横刀', [{ x: 0, y: 100 }, { x: 99.2, y: 100 }], { kerf: 0.6 }),
  ], ['对折', '风险案例', '细连接'], '横刀从折痕一直剪到距开口边仅约 0.8mm，展开后两侧纸桥极窄，检查器判为危险细连接。', { minNecks: 1, verdict: 'danger' }),

  // 16 —— 故障案例：刻孔路径没有闭合 → 不能形成孔
  work(16, '【故障】刻孔未闭合', XUAN_200, F_HV, [
    makePath('hole', arc(50, 100, 26, 0.2, 5.6, 40), { closed: false, name: '未闭合刻孔弧' }),
    hcircle('正常小孔', 80, 60, 5),
  ], ['对折', '故障案例', '刻孔'], '刻孔画了一段开口弧就结束，闭合检查会提示无法形成完整镂空。', { minIssues: 1, verdict: 'warning' }),

  // 17 —— 故障案例：三折竖折，一条纵刀贯穿纸包 → 三条通边缝，断成四片
  work(17, '【故障】三折四断', XUAN_A4, F_TV, [
    cut('三折致命纵刀', [{ x: 35, y: 0 }, { x: 35, y: 297 }], { kerf: 1.2 }),
  ], ['三折', '故障案例', '断片'], '三折纸包上一刀纵贯，三层各产生一条通边缝，展开整纸裂成四条。', { minFragments: 1, verdict: 'danger' }),

  // 18 —— 故障案例：米字折，楔形内一个闭合剪线圈 → 八枚圆形落瓣
  work(18, '【故障】米字八落瓣', XUAN_200, F_MI, [
    cut('米字误剪闭合圆', circle(42, 38, 10, 40), { closed: true, kerf: 1.0 }),
  ], ['米字折', '故障案例', '落瓣'], '米字八层把一个闭合剪线圈复制成八个圆芯，全部成为断开碎片。', { minFragments: 8, verdict: 'danger' }),

  // 19 —— 风险案例：对折横折，近贯通竖刀留下细桥（蜡光纸）
  work(19, '【风险】横折细桥', WAX_200, F_HH, [
    cut('横折近断竖刀', [{ x: 100, y: 0 }, { x: 100, y: 98.8 }], { kerf: 0.8 }),
  ], ['对折', '横折', '蜡光纸', '风险案例', '细连接'], '横折纸包上从折痕向开口边剪到仅剩约 1.2mm，展开上下各一处窄桥。', { minNecks: 1 }),

  // 20 —— 综合范例：A4 对折竖折，枝线 + 花孔 + 点簇的完整窗花（健康）
  work(20, '四季窗花·综合', XUAN_A4, F_HV, [
    cut('主枝', [{ x: 18, y: 288 }, { x: 34, y: 238 }, { x: 48, y: 190 }, { x: 58, y: 150 }, { x: 66, y: 110 }, { x: 72, y: 88 }]),
    cut('枝杈1', [{ x: 58, y: 150 }, { x: 74, y: 160 }, { x: 88, y: 158 }]),
    cut('枝杈2', [{ x: 66, y: 110 }, { x: 48, y: 96 }, { x: 34, y: 78 }]),
    // 大花簇（上部，环 15 瓣 r5）
    hcircle('大花心', 80, 70, 4),
    ...ringCircles('大花尖瓣孔', 80, 70, 15, 5, 6),
    // 中花簇
    hcircle('中心花', 46, 160, 3.5),
    ...ringCircles('中花瓣', 46, 160, 13, 4.5, 5),
    // 下部点簇
    hcircle('下点1', 72, 220, 5.5),
    hcircle('下点2', 90, 240, 4.5),
    hcircle('下点3', 52, 250, 4.5),
    hcircle('下点4', 30, 268, 4),
    hcircle('下点5', 92, 278, 3.5),
    hcircle('侧点A', 14, 120, 3.5),
    hcircle('侧点B', 16, 200, 3.5),
    cut('底部装饰弧', arc(52, 286, 26, 3.4, 5.9, 20), { kerf: 0.6 }),
  ], ['对折', '红宣', '综合', '范例', 'A4'], 'A4 竖折综合作品：一条主枝串起两大花簇与点簇，枝线止于花簇边缘、孔桥安全，适合入门临摹。', { verdict: 'ok', minHoles: 30 }),
];

/** 按 id 取种子 */
export function getSeed(id: string): Artwork | undefined {
  return SEED_WORKS.find((w) => w.id === id);
}
