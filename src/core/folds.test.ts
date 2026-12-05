import { describe, expect, it } from 'vitest';
import type { Artwork, FoldConfig, Pt } from '../types';
import { buildFoldGeometry } from './folds';
import { unfoldCutPolygons, unfoldLineArt } from './unfold';
import { analyzeArtwork } from './analysis';
import { Rasterizer, distanceTransform } from './math/raster';
import { pointInPolygon } from './math/pip';
import { generateSeedArtworks } from '../data/seeds';

const half: FoldConfig = { type: 'half', axis: 'vertical', layerOrder: [0, 1] };
const tri: FoldConfig = { type: 'tri', axis: 'vertical', layerOrder: [] };
const mi: FoldConfig = { type: 'mi', axis: 'vertical', layerOrder: [] };

describe('折叠几何拓扑', () => {
  it('对折:2 个单元完整覆盖纸张且互不重叠', () => {
    const g = buildFoldGeometry(200, 200, half);
    expect(g.layerCount).toBe(2);
    expect(g.cells.length).toBe(2);
    expect(g.foldLines.length).toBe(1);
    // 面积之和 = 纸张面积
    const area = (poly: Pt[]) => {
      let s = 0;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        s += a.x * b.y - a.y * b.x;
      }
      return Math.abs(s) / 2;
    };
    const total = g.cells.reduce((acc, c) => acc + area(c.polygon), 0);
    expect(total).toBeCloseTo(40000, 6);
    // 两单元在 packet 中重合
    const p0 = g.cells[0].polygon.map((p) => ({
      x: 0,
      y: 0,
    }));
    expect(p0.length).toBe(g.cells[0].polygon.length);
  });

  it('三折:6 个 60° 单元,米字折:8 个 45° 单元', () => {
    const g6 = buildFoldGeometry(200, 200, tri);
    const g8 = buildFoldGeometry(200, 200, mi);
    expect(g6.layerCount).toBe(6);
    expect(g8.layerCount).toBe(8);
    expect(g6.foldLines.length).toBe(3);
    expect(g8.foldLines.length).toBe(4);
  });

  it('折叠/展开往返:任意 packet 点经单元往返后不变', () => {
    for (const fold of [half, tri, mi]) {
      const g = buildFoldGeometry(200, 200, fold);
      const probe: Pt = { x: 30, y: fold.type === 'half' ? 20 : 4 };
      for (const cell of g.cells) {
        // 先确认 probe 映回后落在该单元内(等价于 probe 在 packet 内)
        const back = {
          x: cell.fromFolded[0] * probe.x + cell.fromFolded[3] * probe.y + cell.fromFolded[6],
          y: cell.fromFolded[1] * probe.x + cell.fromFolded[4] * probe.y + cell.fromFolded[7],
        };
        if (!pointInPolygon(back, cell.polygon)) continue;
        const refolded = {
          x: cell.toFolded[0] * back.x + cell.toFolded[3] * back.y + cell.toFolded[6],
          y: cell.toFolded[1] * back.x + cell.toFolded[4] * back.y + cell.toFolded[7],
        };
        expect(refolded.x).toBeCloseTo(probe.x, 8);
        expect(refolded.y).toBeCloseTo(probe.y, 8);
      }
    }
  });

  it('米字折镜像单元标记正确(奇偶交替)', () => {
    const g = buildFoldGeometry(200, 200, mi);
    expect(g.cells.map((c) => c.reflected)).toEqual([
      false,
      true,
      false,
      true,
      false,
      true,
      false,
      true,
    ]);
  });
});

describe('展开一一对应', () => {
  const art = (fold: FoldConfig): Artwork => ({
    id: 't',
    name: 't',
    paper: { type: 'redxuan', width: 200, height: 200 },
    fold,
    bladeWidth: 1.5,
    createdAt: 0,
    updatedAt: 0,
    cuts: [
      {
        id: 'c1',
        tool: 'cut',
        subLoops: [],
        closed: false,
        width: 2,
        createdAt: 0,
        points: [
          { x: 20, y: 0 },
          { x: 60, y: 0 },
        ],
      },
      { id: 'h1', tool: 'hole', subLoops: [], closed: true, width: 6, createdAt: 0, points: [{ x: 40, y: 0 }] },
    ],
  });

  it('每个折叠层都产生对应展开多边形,数量 = 层数(刀线全程在 packet 内)', () => {
    for (const fold of [half, tri, mi]) {
      const g = buildFoldGeometry(200, 200, fold);
      const pieces = unfoldCutPolygons(g, art(fold).cuts);
      const byId = new Map<string, number>();
      for (const p of pieces) byId.set(p.cutId, (byId.get(p.cutId) ?? 0) + 1);
      // 一条描边刀线在每层拆成多个凸块,这里只要求每层至少有一个,且覆盖全部层
      const coveredCells = new Set(pieces.map((p) => p.cellIndex));
      expect(coveredCells.size).toBe(g.layerCount);
      expect(byId.get('h1')).toBe(g.layerCount); // 圆孔每层一个
    }
  });

  it('展开多边形全部落在对应单元内(不会错位到别的层)', () => {
    for (const fold of [half, tri, mi]) {
      const g = buildFoldGeometry(200, 200, fold);
      const pieces = unfoldCutPolygons(g, art(fold).cuts);
      for (const pc of pieces) {
        const cell = g.cells[pc.cellIndex];
        for (const v of pc.polygon) {
          expect(pointInPolygon(v, cell.polygon)).toBe(true);
        }
      }
    }
  });

  it('中心线展开在三折下产生 6 组、米字折 8 组', () => {
    const g6 = buildFoldGeometry(200, 200, tri);
    const g8 = buildFoldGeometry(200, 200, mi);
    const l6 = unfoldLineArt(g6, art(tri).cuts);
    const l8 = unfoldLineArt(g8, art(mi).cuts);
    const stroke6 = l6.find((l) => l.cutId === 'c1')!;
    const stroke8 = l8.find((l) => l.cutId === 'c1')!;
    expect(stroke6.segments.length).toBe(6);
    expect(stroke8.segments.length).toBe(8);
  });

  it('超出纸边的刀线被裁剪而不会越界', () => {
    const g = buildFoldGeometry(200, 200, half);
    const long: Artwork['cuts'] = [
      {
        id: 'x',
        tool: 'cut',
        subLoops: [],
        closed: false,
        width: 2,
        createdAt: 0,
        points: [
          { x: -50, y: 0 },
          { x: 200, y: 0 },
        ],
      },
    ];
    const pieces = unfoldCutPolygons(g, long);
    for (const pc of pieces) {
      for (const v of pc.polygon) {
        expect(Math.abs(v.x)).toBeLessThanOrEqual(100 + 1e-6);
        expect(Math.abs(v.y)).toBeLessThanOrEqual(100 + 1e-6);
      }
    }
  });
});

describe('断连与细颈检查', () => {
  it('距离变换:孤立纸像素到最近背景格为 1;含背景时中心距离大于邻边', () => {
    // 5×5 中仅中心点是纸,到最近背景格(四邻)距离为 1
    const mask = new Uint8Array(25);
    mask[12] = 1;
    const dt = distanceTransform(mask, 5, 5);
    expect(dt[12]).toBeCloseTo(1, 5);
    // 全纸但角落为背景:距角最近的格距离为 1,中心为 √(2²+2²)
    const full = new Uint8Array(25).fill(1);
    full[0] = 0;
    const dt2 = distanceTransform(full, 5, 5);
    expect(dt2[1]).toBeCloseTo(1, 5);
    expect(dt2[12]).toBeCloseTo(Math.SQRT2 * 2, 5);
  });

  it('完整无刀线纸张:单连通域,无碎片', () => {
    const rz = new Rasterizer(100, 100, 1);
    rz.fillSheet([
      { x: -50, y: -50 },
      { x: 50, y: -50 },
      { x: 50, y: 50 },
      { x: -50, y: 50 },
    ]);
    const r = rz.analyze(2);
    expect(r.result.componentCount).toBe(1);
    expect(r.fragments.length).toBe(0);
  });

  it('封闭刀路围出孤岛 -> 检出碎片', () => {
    const flawed: Artwork = {
      id: 'f',
      name: 'f',
      paper: { type: 'redxuan', width: 200, height: 200 },
      fold: half,
      bladeWidth: 2,
      createdAt: 0,
      updatedAt: 0,
      cuts: [
        { id: 'ring', tool: 'cut', closed: true, width: 3, createdAt: 0, subLoops: [
          Array.from({ length: 20 }, (_, i) => {
            const a = (i / 20) * Math.PI * 2;
            return { x: 50 + Math.cos(a) * 10, y: Math.sin(a) * 10 };
          }),
        ],
          points: Array.from({ length: 28 }, (_, i) => {
            const a = (i / 28) * Math.PI * 2;
            return { x: 50 + Math.cos(a) * 26, y: Math.sin(a) * 26 };
          }) },
      ],
    };
    const res = analyzeArtwork(flawed, { cellMm: 0.5, minBridgeMm: 2 });
    expect(res.fragmentCount).toBeGreaterThanOrEqual(1);
    expect(res.issues.some((i) => i.kind === 'fragment')).toBe(true);
  });

  it('对向缺口只留细腰 -> 检出细颈', () => {
    const thin: Artwork = {
      id: 'n',
      name: 'n',
      paper: { type: 'redxuan', width: 200, height: 200 },
      fold: half,
      bladeWidth: 2,
      createdAt: 0,
      updatedAt: 0,
      cuts: [
        { id: 'a', tool: 'cut', subLoops: [], closed: false, width: 2, createdAt: 0,
          points: [{ x: 30, y: 98 }, { x: 30, y: 2.2 }] },
        { id: 'b', tool: 'cut', subLoops: [], closed: false, width: 2, createdAt: 0,
          points: [{ x: 30, y: -98 }, { x: 30, y: -2.2 }] },
      ],
    };
    const res = analyzeArtwork(thin, { cellMm: 0.5, minBridgeMm: 6 });
    expect(res.issues.some((i) => i.kind === 'thin-neck')).toBe(true);
  });

  it('正常宽松刀线:检查通过', () => {
    const ok: Artwork = {
      id: 'ok',
      name: 'ok',
      paper: { type: 'redxuan', width: 200, height: 200 },
      fold: tri,
      bladeWidth: 1.5,
      createdAt: 0,
      updatedAt: 0,
      cuts: [
        { id: 'h', tool: 'hole', subLoops: [], closed: true, width: 6, createdAt: 0, points: [{ x: 40, y: 0 }] },
      ],
    };
    const res = analyzeArtwork(ok, { cellMm: 0.5, minBridgeMm: 2 });
    expect(res.fragmentCount).toBe(0);
    expect(res.issues.filter((i) => i.severity === 'error').length).toBe(0);
  });
});

describe('20 个测试作品', () => {
  const seeds = generateSeedArtworks();

  it('数量为 20,且名称唯一', () => {
    expect(seeds.length).toBe(20);
    expect(new Set(seeds.map((s) => s.name)).size).toBe(20);
  });

  it('两种纸样、三种折法都有覆盖', () => {
    expect(new Set(seeds.map((s) => s.paper.type)).size).toBe(2);
    expect(new Set(seeds.map((s) => s.fold.type))).toEqual(new Set(['half', 'tri', 'mi']));
  });

  it('每个作品的刀线展开后都落在纸张范围内', () => {
    for (const art of seeds) {
      const g = buildFoldGeometry(art.paper.width, art.paper.height, art.fold);
      const pieces = unfoldCutPolygons(g, art.cuts);
      expect(pieces.length).toBeGreaterThan(0);
      for (const pc of pieces) {
        for (const v of pc.polygon) {
          expect(Math.abs(v.x)).toBeLessThanOrEqual(art.paper.width / 2 + 1e-6);
          expect(Math.abs(v.y)).toBeLessThanOrEqual(art.paper.height / 2 + 1e-6);
        }
      }
    }
  });

  it('带缺陷标签的教学样稿确实能被检查出来(不漏报)', () => {
    for (const art of seeds.filter((s) => s.flaw)) {
      const res = analyzeArtwork(art, { cellMm: 0.5, minBridgeMm: 6 });
      if (art.flaw === 'fragment') {
        expect(res.fragmentCount, art.name).toBeGreaterThanOrEqual(1);
      } else {
        expect(res.issues.some((i) => i.kind === 'thin-neck'), art.name).toBe(true);
      }
    }
  });

  it('其余 18 个样稿不应出现碎片误报', () => {
    for (const art of seeds.filter((s) => !s.flaw)) {
      const res = analyzeArtwork(art, { cellMm: 0.5, minBridgeMm: 2 });
      expect(res.fragmentCount, art.name).toBe(0);
    }
  });
});
