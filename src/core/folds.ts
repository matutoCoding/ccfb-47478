// 折叠几何:把纸张沿折痕拆成若干全等【单元】,每个单元给出到折叠后 packet
// 的等距变换(旋转/反射)。展开 = 对同一组刀线逐单元做逆变换后与单元多边形求交,
// 因此【展开图与折叠刀线在数学上一一对应,不可能错位】。

import type { FoldConfig, FoldCell, FoldGeometry, Pt } from '../types';
import * as M from './math/mat3';
import { clipConvex, clipHalfPlane, ensureCCW, lineRectIntersection } from './math/shapes';

const DEG = Math.PI / 180;

function sheetRect(w: number, h: number): Pt[] {
  const hw = w / 2;
  const hh = h / 2;
  // CCW
  return [
    { x: -hw, y: -hh },
    { x: hw, y: -hh },
    { x: hw, y: hh },
    { x: -hw, y: hh },
  ];
}

function halfPlaneRay(origin: Pt, angle: number): [Pt, Pt] {
  // 有向直线,左侧为半平面内部
  return [origin, { x: origin.x + Math.cos(angle), y: origin.y + Math.sin(angle) }];
}

/** 构造径向折法(三折 n=6 / 米字折 n=8):n 个 theta 扇形单元 */
function radialGeometry(w: number, h: number, n: number, thetaRad: number): FoldGeometry {
  const sheet = ensureCCW(sheetRect(w, h));
  const halfW = w / 2;
  const halfH = h / 2;
  const cells: FoldCell[] = [];
  const foldLines: { a: Pt; b: Pt }[] = [];

  for (let k = 0; k < n; k++) {
    const a0 = k * thetaRad; // 单元起始角
    const a1 = (k + 1) * thetaRad; // 单元结束角
    // packet 坐标:扇形中线转到 +x 轴。偶数单元纯旋转,奇数单元再关于中线镜像。
    const bisector = (a0 + a1) / 2;
    const linearEven = M.rotate(-bisector);
    const linearOdd = M.multiply(M.reflect(0), M.rotate(-bisector));
    const toFolded = k % 2 === 0 ? linearEven : linearOdd;
    const fromFolded = M.invert(toFolded);

    // 用两条有向射线作为半平面,从整张纸裁出 CCW 扇形 a0..a1:
    // 边界1沿 a0 方向(角度从 a0 增大进入扇形),边界2沿 a1+180° 方向。
    const [s0, e0] = halfPlaneRay({ x: 0, y: 0 }, a0);
    const [s1, e1] = halfPlaneRay({ x: 0, y: 0 }, a1 + Math.PI);
    let poly = clipHalfPlane(sheet, s0, e0);
    poly = clipHalfPlane(poly, s1, e1);
    poly = ensureCCW(poly);

    cells.push({
      index: k,
      polygon: poly,
      toFolded,
      fromFolded,
      reflected: k % 2 === 1,
    });
  }

  // 折痕:每条过中心、角度为 k*theta 的直线在纸内的线段
  const creaseCount = n / 2;
  for (let k = 0; k < creaseCount; k++) {
    const ang = k * thetaRad;
    const seg = lineRectIntersection(
      { x: 0, y: 0 },
      { x: Math.cos(ang), y: Math.sin(ang) },
      halfW,
      halfH
    );
    if (seg) foldLines.push({ a: seg[0], b: seg[1] });
  }

  // packet = 单元 0 变换后的形状(所有单元变换后重合)
  const packetPolygon = cells[0].polygon.map((p) => M.apply(cells[0].toFolded, p));

  return {
    type: n === 6 ? 'tri' : 'mi',
    layerCount: n,
    cells,
    packetPolygon: ensureCCW(packetPolygon),
    foldLines,
  };
}

/** 对折(单条折痕,2 层) */
function halfGeometry(w: number, h: number, axis: 'vertical' | 'horizontal'): FoldGeometry {
  const hw = w / 2;
  const hh = h / 2;
  const cells: FoldCell[] = [];
  const foldLines: { a: Pt; b: Pt }[] = [];

  if (axis === 'vertical') {
    // 折痕 x=0;左单元关于 x=0 镜像到右侧 packet
    const leftPoly = ensureCCW([
      { x: -hw, y: -hh },
      { x: 0, y: -hh },
      { x: 0, y: hh },
      { x: -hw, y: hh },
    ]);
    const rightPoly = ensureCCW([
      { x: 0, y: -hh },
      { x: hw, y: -hh },
      { x: hw, y: hh },
      { x: 0, y: hh },
    ]);
    const leftTo = M.reflect(90 * DEG); // 关于竖直线 x=0
    cells.push({
      index: 0,
      polygon: leftPoly,
      toFolded: leftTo,
      fromFolded: M.invert(leftTo),
      reflected: true,
    });
    cells.push({
      index: 1,
      polygon: rightPoly,
      toFolded: M.identity(),
      fromFolded: M.identity(),
      reflected: false,
    });
    foldLines.push({ a: { x: 0, y: -hh }, b: { x: 0, y: hh } });
  } else {
    // 折痕 y=0;下单元关于 y=0 镜像到上侧 packet
    const bottomPoly = ensureCCW([
      { x: -hw, y: -hh },
      { x: hw, y: -hh },
      { x: hw, y: 0 },
      { x: -hw, y: 0 },
    ]);
    const topPoly = ensureCCW([
      { x: -hw, y: 0 },
      { x: hw, y: 0 },
      { x: hw, y: hh },
      { x: -hw, y: hh },
    ]);
    const bottomTo = M.reflect(0); // 关于水平线 y=0
    cells.push({
      index: 0,
      polygon: bottomPoly,
      toFolded: bottomTo,
      fromFolded: M.invert(bottomTo),
      reflected: true,
    });
    cells.push({
      index: 1,
      polygon: topPoly,
      toFolded: M.identity(),
      fromFolded: M.identity(),
      reflected: false,
    });
    foldLines.push({ a: { x: -hw, y: 0 }, b: { x: hw, y: 0 } });
  }

  const packetPolygon = cells[1].polygon.map((p) => M.apply(cells[1].toFolded, p));
  return {
    type: 'half',
    layerCount: 2,
    cells,
    packetPolygon: ensureCCW(packetPolygon),
    foldLines,
  };
}

/** 根据纸张与折法配置生成完整折叠几何 */
export function buildFoldGeometry(
  w: number,
  h: number,
  fold: FoldConfig
): FoldGeometry {
  switch (fold.type) {
    case 'half':
      return halfGeometry(w, h, fold.axis);
    case 'tri':
      return radialGeometry(w, h, 6, 60 * DEG);
    case 'mi':
      return radialGeometry(w, h, 8, 45 * DEG);
  }
}

/** 把 packet 坐标点经某单元映回纸张坐标 */
export function unfoldPoint(cell: FoldCell, p: Pt): Pt {
  return M.apply(cell.fromFolded, p);
}

/** 把纸张坐标点经某单元映到 packet */
export function foldPoint(cell: FoldCell, p: Pt): Pt {
  return M.apply(cell.toFolded, p);
}
