// 2D 几何工具:凸多边形裁剪、刀线描边、圆弧、点包含。
// 全部为确定性纯函数,折叠单元与 packet 均为凸多边形,因此 Sutherland–Hodgman 适用。

import type { Pt } from '../../types';
import { EPS } from './mat3';

export const pt = (x: number, y: number): Pt => ({ x, y });

export function sub(a: Pt, b: Pt): Pt {
  return { x: a.x - b.x, y: a.y - b.y };
}

export function add(a: Pt, b: Pt): Pt {
  return { x: a.x + b.x, y: a.y + b.y };
}

export function scale(a: Pt, s: number): Pt {
  return { x: a.x * s, y: a.y * s };
}

export function cross(a: Pt, b: Pt): number {
  return a.x * b.y - a.y * b.x;
}

export function dist(a: Pt, b: Pt): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** 有向直线 a->b,点 p 在左侧(内侧)判定,含边界 */
function insideHalfPlane(p: Pt, a: Pt, b: Pt): boolean {
  return cross(sub(b, a), sub(p, a)) >= -EPS;
}

function intersectLine(p1: Pt, p2: Pt, a: Pt, b: Pt): Pt {
  const dir = sub(p2, p1);
  const edge = sub(b, a);
  const t = cross(sub(a, p1), edge) / cross(dir, edge);
  return add(p1, scale(dir, t));
}

/**
 * 单条有向直线 a->b 的半平面裁剪,保留直线【左侧】(cross>=0)区域。
 * 用于折痕射线围成的扇形,两条半平面各自独立、不闭合。
 */
export function clipHalfPlane(subject: Pt[], a: Pt, b: Pt): Pt[] {
  const out: Pt[] = [];
  if (subject.length === 0) return out;
  for (let j = 0; j < subject.length; j++) {
    const cur = subject[j];
    const prev = subject[(j + subject.length - 1) % subject.length];
    const curIn = insideHalfPlane(cur, a, b);
    const prevIn = insideHalfPlane(prev, a, b);
    if (curIn) {
      if (!prevIn) out.push(intersectLine(prev, cur, a, b));
      out.push(cur);
    } else if (prevIn) {
      out.push(intersectLine(prev, cur, a, b));
    }
  }
  const dedup: Pt[] = [];
  for (const p of out) {
    const last = dedup[dedup.length - 1];
    if (!last || dist(last, p) > 1e-7) dedup.push(p);
  }
  if (dedup.length > 1 && dist(dedup[0], dedup[dedup.length - 1]) <= 1e-7) dedup.pop();
  return dedup;
}

/**
 * Sutherland–Hodgman:用凸裁剪多边形 clip 裁剪 subject,返回仍为凸的多边形。
 * 裁剪多边形顶点按逆时针(CCW)给出,保留每条有向边左侧区域。
 */
export function clipConvex(subject: Pt[], clip: Pt[]): Pt[] {
  let out = subject.slice();
  for (let i = 0; i < clip.length; i++) {
    if (out.length === 0) return [];
    out = clipHalfPlane(out, clip[i], clip[(i + 1) % clip.length]);
  }
  return out;
}

/** 点是否在凸多边形内(CCW),含边界 */
export function pointInConvex(p: Pt, poly: Pt[]): boolean {
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if (cross(sub(b, a), sub(p, a)) < -1e-7) return false;
  }
  return true;
}

/** 线段与凸多边形求交,返回落在内部的 0/1 条线段端点对 */
export function clipSegmentToConvex(p0: Pt, p1: Pt, poly: Pt[]): [Pt, Pt] | null {
  const res = clipConvex([p0, p1], poly);
  if (res.length < 2) return null;
  // 两点多边形裁剪后最多两个端点
  let a = res[0];
  let b = res[res.length - 1];
  if (dist(a, b) < 1e-7) return null;
  return [a, b];
}

/** 折线裁剪到凸多边形,输出若干内部线段(用于中心线打印导出) */
export function clipPolylineToConvex(points: Pt[], closed: boolean, poly: Pt[]): Pt[][] {
  const segs: [Pt, Pt][] = [];
  const n = points.length;
  const limit = closed ? n : n - 1;
  for (let i = 0; i < limit; i++) {
    segs.push([points[i], points[(i + 1) % n]]);
  }
  const out: Pt[][] = [];
  for (const [a, b] of segs) {
    const r = clipSegmentToConvex(a, b, poly);
    if (r) out.push(r);
  }
  return out;
}

const JOIN_SEGMENTS = 12;

function circlePieces(center: Pt, r: number, seg = JOIN_SEGMENTS): Pt[] {
  const poly: Pt[] = [];
  for (let i = 0; i < seg; i++) {
    const ang = (i / seg) * Math.PI * 2;
    poly.push({ x: center.x + Math.cos(ang) * r, y: center.y + Math.sin(ang) * r });
  }
  return poly;
}

/**
 * 把一条刀线按宽度描边,拆成一组凸多边形(线段四边形 + 圆形接头 + 端帽)。
 * 重叠区域在栅格化/三角填充时自动合并,无需布尔并集。
 */
export function strokeToConvexPieces(points: Pt[], width: number, closed: boolean): Pt[][] {
  const pieces: Pt[][] = [];
  if (points.length < 2) return pieces;
  const r = width / 2;
  const n = points.length;
  const limit = closed ? n : n - 1;

  for (let i = 0; i < limit; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const d = dist(a, b);
    if (d < 1e-9) continue;
    const nx = (-(b.y - a.y) / d) * r;
    const ny = ((b.x - a.x) / d) * r;
    pieces.push([
      { x: a.x + nx, y: a.y + ny },
      { x: b.x + nx, y: b.y + ny },
      { x: b.x - nx, y: b.y - ny },
      { x: a.x - nx, y: a.y - ny },
    ]);
    // 接头圆(闭合环每个顶点都加;开放折线只加内部顶点)
    if (closed || (i > 0 && i < limit - 1) || limit > 1) {
      pieces.push(circlePieces(b, r));
    }
  }
  if (!closed) {
    pieces.push(circlePieces(points[0], r));
    pieces.push(circlePieces(points[n - 1], r));
  } else {
    pieces.push(circlePieces(points[0], r));
  }
  return pieces.filter((p) => p.length >= 3);
}

/** 圆孔 -> 凸 24 边形 */
export function holeToPolygon(center: Pt, radius: number): Pt[] {
  return circlePieces(center, Math.max(radius, 0.05), 24);
}

/** 三点求圆(返回圆心与半径),三点共线时返回 null */
export function circleFrom3(p1: Pt, p2: Pt, p3: Pt): { center: Pt; radius: number } | null {
  const ax = p1.x,
    ay = p1.y,
    bx = p2.x,
    by = p2.y,
    cx = p3.x,
    cy = p3.y;
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-9) return null;
  const ux =
    ((ax * ax + ay * ay) * (by - cy) +
      (bx * bx + by * by) * (cy - ay) +
      (cx * cx + cy * cy) * (ay - by)) /
    d;
  const uy =
    ((ax * ax + ay * ay) * (cx - bx) +
      (bx * bx + by * by) * (ax - cx) +
      (cx * cx + cy * cy) * (bx - ax)) /
    d;
  const center = { x: ux, y: uy };
  return { center, radius: dist(center, p1) };
}

/** 沿圆心角从 a 到 b 采样(默认取劣弧),返回折线点(含两端) */
export function sampleArc(center: Pt, radius: number, pA: Pt, pB: Pt, seg = 20): Pt[] {
  let a0 = Math.atan2(pA.y - center.y, pA.x - center.x);
  let a1 = Math.atan2(pB.y - center.y, pB.x - center.x);
  let delta = a1 - a0;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  const out: Pt[] = [];
  for (let i = 0; i <= seg; i++) {
    const ang = a0 + (delta * i) / seg;
    out.push({ x: center.x + Math.cos(ang) * radius, y: center.y + Math.sin(ang) * radius });
  }
  return out;
}

/** 无限直线(过 a,b)与轴对齐矩形求交,返回线段;无交点返回 null。矩形以中心原点、半宽半高给出 */
export function lineRectIntersection(
  a: Pt,
  b: Pt,
  halfW: number,
  halfH: number
): [Pt, Pt] | null {
  const dir = sub(b, a);
  const rect = [
    { x: -halfW, y: -halfH },
    { x: halfW, y: -halfH },
    { x: halfW, y: halfH },
    { x: -halfW, y: halfH },
  ];
  const hits: Pt[] = [];
  for (let i = 0; i < 4; i++) {
    const r0 = rect[i];
    const r1 = rect[(i + 1) % 4];
    const edge = sub(r1, r0);
    const denom = cross(dir, edge);
    if (Math.abs(denom) < 1e-12) continue;
    const t = cross(sub(r0, a), edge) / denom;
    const u = cross(sub(r0, a), dir) / denom;
    if (u >= -EPS && u <= 1 + EPS) {
      const p = add(a, scale(dir, t));
      if (!hits.some((h) => dist(h, p) < 1e-7)) hits.push(p);
    }
  }
  if (hits.length < 2) return null;
  // 沿直线方向排序
  hits.sort((p, q) => {
    const tp = dir.x !== 0 ? (p.x - a.x) / dir.x : (p.y - a.y) / dir.y;
    const tq = dir.x !== 0 ? (q.x - a.x) / dir.x : (q.y - a.y) / dir.y;
    return tp - tq;
  });
  return [hits[0], hits[hits.length - 1]];
}

/** 多边形面积(带符号),CCW 为正 */
export function signedArea(poly: Pt[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    s += cross(a, b);
  }
  return s / 2;
}

/** 强制 CCW */
export function ensureCCW(poly: Pt[]): Pt[] {
  return signedArea(poly) < 0 ? poly.slice().reverse() : poly;
}
