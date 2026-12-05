import { describe, expect, it } from 'vitest';
import * as M from './mat3';
import {
  clipConvex,
  clipHalfPlane,
  clipPolylineToConvex,
  circleFrom3,
  pointInConvex,
  sampleArc,
  strokeToConvexPieces,
} from './shapes';
import { pointInPolygon } from './pip';

describe('mat3 等距变换', () => {
  it('反射矩阵行列式为 -1,旋转为 +1', () => {
    expect(M.determinant(M.reflect(0.3))).toBeCloseTo(-1, 10);
    expect(M.determinant(M.rotate(0.7))).toBeCloseTo(1, 10);
  });

  it('逆变换还原坐标', () => {
    const mats = [
      M.rotate(0.9),
      M.reflect(0.4),
      M.multiply(M.reflect(0), M.rotate(-0.785)),
      M.translate(3, -2),
    ];
    const p = { x: 12.5, y: -7.25 };
    for (const m of mats) {
      const fp = M.apply(m, p);
      const back = M.apply(M.invert(m), fp);
      expect(back.x).toBeCloseTo(p.x, 9);
      expect(back.y).toBeCloseTo(p.y, 9);
    }
  });

  it('反射保持距离不变(等距)', () => {
    const m = M.multiply(M.reflect(0), M.rotate(-Math.PI / 3));
    const a = { x: 4, y: 1 };
    const b = { x: -3, y: 6 };
    const fa = M.apply(m, a);
    const fb = M.apply(m, b);
    expect(Math.hypot(fa.x - fb.x, fa.y - fb.y)).toBeCloseTo(Math.hypot(a.x - b.x, a.y - b.y), 9);
  });
});

describe('凸多边形裁剪', () => {
  const square = [
    { x: -10, y: -10 },
    { x: 10, y: -10 },
    { x: 10, y: 10 },
    { x: -10, y: 10 },
  ];

  it('半平面裁出半个正方形(有向边左侧保留)', () => {
    // (0,-10)->(0,10) 的左侧为 x<=0
    const half = clipHalfPlane(
      square,
      { x: 0, y: -10 },
      { x: 0, y: 10 }
    );
    expect(half.length).toBeGreaterThanOrEqual(3);
    for (const p of half) expect(p.x).toBeLessThanOrEqual(1e-8);
  });

  it('完全在外返回空', () => {
    // 半平面 x<=-50(有向边 (50,10)->(50,-10) 左侧),正方形 x∈[-10,10] 全部在外侧
    const out = clipHalfPlane(
      square,
      { x: 50, y: 10 },
      { x: 50, y: -10 }
    );
    expect(out.length).toBe(0);
  });

  it('点包含判定', () => {
    expect(pointInConvex({ x: 0, y: 0 }, square)).toBe(true);
    expect(pointInConvex({ x: 11, y: 0 }, square)).toBe(false);
    expect(pointInPolygon({ x: 0, y: 0 }, square)).toBe(true);
  });

  it('折线裁剪输出均在多边形内', () => {
    const poly = clipHalfPlane(
      square,
      { x: 0, y: -10 },
      { x: 0, y: 10 }
    );
    const segs = clipPolylineToConvex(
      [
        { x: -20, y: 0 },
        { x: 20, y: 0 },
      ],
      false,
      poly
    );
    expect(segs.length).toBe(1);
    for (const [a, b] of segs) {
      expect(pointInConvex(a, poly)).toBe(true);
      expect(pointInConvex(b, poly)).toBe(true);
    }
  });
});

describe('刀线描边', () => {
  it('开放折线生成四边形+圆头且全部为凸多边形', () => {
    const pieces = strokeToConvexPieces(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      2,
      false
    );
    expect(pieces.length).toBeGreaterThan(3);
    for (const p of pieces) {
      expect(p.length).toBeGreaterThanOrEqual(3);
      // 凸性:所有边叉积同号
      let sign = 0;
      for (let i = 0; i < p.length; i++) {
        const a = p[i];
        const b = p[(i + 1) % p.length];
        const c = p[(i + 2) % p.length];
        const cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
        if (Math.abs(cr) > 1e-9) {
          const s = Math.sign(cr);
          if (sign === 0) sign = s;
          else expect(s).toBe(sign);
        }
      }
    }
  });

  it('圆弧采样落在圆上', () => {
    const c = { x: 5, y: -2 };
    const pts = sampleArc(c, 10, { x: 15, y: -2 }, { x: 5, y: 8 });
    for (const p of pts) {
      expect(Math.hypot(p.x - c.x, p.y - c.y)).toBeCloseTo(10, 8);
    }
  });

  it('三点求圆', () => {
    const r = circleFrom3({ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 1 });
    expect(r).not.toBeNull();
    expect(r!.center.x).toBeCloseTo(1, 9);
    expect(r!.center.y).toBeCloseTo(0, 9);
    expect(r!.radius).toBeCloseTo(1, 9);
  });
});
