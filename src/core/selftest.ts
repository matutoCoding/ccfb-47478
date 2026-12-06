/**
 * 引擎自检（浏览器与 Node 共用）：
 * A. 折叠映射不变量；B. 折叠↔展开一一对应；C. 拓扑合成夹具；D. 20 种子审计。
 * 教学页可直接运行并展示结果；scripts/selftest.ts 是 Node 入口。
 */
import { buildFoldMap, validateFoldMap, unfoldPath, unfoldAll, applyAffine } from './fold';
import { checkArtwork } from './check';
import { rasterizeUnfolded } from './raster';
import { analyzeTopology } from './topology';
import { SEED_WORKS } from './seeds';
import { makePath, circle } from './geometry';
import type { Artwork, FoldSpec, PaperSpec } from './types';

export interface SelftestLine {
  ok: boolean;
  group: string;
  name: string;
  detail?: string;
}
export interface SelftestResult {
  pass: number;
  fail: number;
  lines: SelftestLine[];
  seedAudit: { id: string; name: string; verdict: string; fragments: number; necks: number; holes: number; issues: number; ms: number }[];
}

export function runSelfTests(): SelftestResult {
  const lines: SelftestLine[] = [];
  let pass = 0;
  let fail = 0;
  const assert = (cond: boolean, group: string, name: string, detail = '') => {
    lines.push({ ok: cond, group, name, detail: cond ? undefined : detail });
    if (cond) pass++; else fail++;
  };

  // A. FoldMap 不变量
  const paperCases: PaperSpec[] = [
    { kind: 'xuan-red', widthMm: 200, heightMm: 200 },
    { kind: 'xuan-red', widthMm: 240, heightMm: 240 },
    { kind: 'xuan-red', widthMm: 210, heightMm: 297 },
    { kind: 'wax-red', widthMm: 180, heightMm: 180 },
    { kind: 'wax-red', widthMm: 300, heightMm: 200 },
  ];
  const foldCases: FoldSpec[] = [
    { kind: 'half', axis: 'v' }, { kind: 'half', axis: 'h' },
    { kind: 'third', axis: 'v' }, { kind: 'third', axis: 'h' }, { kind: 'mi' },
  ];
  for (const p of paperCases) {
    for (const f of foldCases) {
      const map = buildFoldMap(p, f);
      const errs = validateFoldMap(map, p);
      assert(errs.length === 0, 'A 折叠映射', `${f.kind}/${f.axis ?? '-'} @${p.widthMm}x${p.heightMm} 不变量`, errs.join('; '));
    }
  }

  // B. 对应关系
  {
    const paper: PaperSpec = { kind: 'xuan-red', widthMm: 200, heightMm: 200 };
    const cases: { f: FoldSpec; creasePoint: { x: number; y: number } }[] = [
      { f: { kind: 'half', axis: 'v' }, creasePoint: { x: 0, y: 80 } },
      { f: { kind: 'half', axis: 'h' }, creasePoint: { x: 80, y: 0 } },
      { f: { kind: 'third', axis: 'v' }, creasePoint: { x: 0, y: 80 } },
      { f: { kind: 'third', axis: 'h' }, creasePoint: { x: 80, y: 0 } },
      { f: { kind: 'mi' }, creasePoint: { x: 0, y: 100 } },
    ];
    for (const c of cases) {
      const map = buildFoldMap(paper, c.f);
      const path = makePath('cut', [{ x: c.creasePoint.x, y: c.creasePoint.y }, { x: c.creasePoint.x + 20, y: c.creasePoint.y + 10 }]);
      const copies = unfoldPath(path, map);
      assert(copies.length === map.layerCount, 'B 一一对应', `${c.f.kind} 副本数=层数`, `got ${copies.length}`);
      assert(copies.every((cp) => cp.points.length === 2), 'B 一一对应', `${c.f.kind} 副本顶点数一致`);
      const mapped = map.transforms.map((t) => applyAffine(t, c.creasePoint));
      const first = mapped[0];
      const pairSame = mapped.filter((q) => Math.abs(q.x - first.x) < 1e-7 && Math.abs(q.y - first.y) < 1e-7).length;
      const allSame = pairSame === mapped.length;
      assert(allSame || pairSame >= 2, 'B 折痕重合', `${c.f.kind} 折痕点映射重合`, JSON.stringify(mapped.map((q) => [q.x.toFixed(1), q.y.toFixed(1)])));
    }
    const map = buildFoldMap(paper, { kind: 'mi' });
    const src = makePath('hole', circle(40, 40, 8, 24));
    const copies = unfoldPath(src, map);
    const inSheet = copies.every((cp) => cp.points.every((q) => q.x >= -1e-6 && q.x <= 200 + 1e-6 && q.y >= -1e-6 && q.y <= 200 + 1e-6));
    assert(inSheet, 'B 一一对应', '米字展开 8 副本全部在纸面内');
  }

  // C. 合成夹具
  const checkWith = (paths: Artwork['paths'], paper: PaperSpec, fold: FoldSpec) =>
    checkArtwork({ id: 'fixture', name: 'fixture', paper, fold, paths, createdAt: 0, updatedAt: 0, origin: 'user', tags: [] });
  {
    const r = checkWith([makePath('cut', [{ x: 50, y: 0 }, { x: 50, y: 200 }], { kerfMm: 1.2 })],
      { kind: 'xuan-red', widthMm: 200, heightMm: 200 }, { kind: 'half', axis: 'v' });
    assert(r.report.fragments.length >= 1, 'C 断连检查', 'C1 通边断刀检出碎片', `fragments=${r.report.fragments.length}`);
    assert(r.report.verdict === 'danger', 'C 断连检查', 'C1 判定 danger', r.report.verdict);
  }
  {
    const r = checkWith([makePath('cut', circle(55, 100, 22, 48), { closed: true, kerfMm: 1 })],
      { kind: 'xuan-red', widthMm: 200, heightMm: 200 }, { kind: 'half', axis: 'v' });
    assert(r.report.fragments.length >= 2, 'C 断连检查', 'C2 闭合剪线圈检出 2 落瓣', `fragments=${r.report.fragments.length}`);
  }
  {
    const r = checkWith([makePath('cut', [{ x: 0, y: 100 }, { x: 98.2, y: 100 }], { kerfMm: 0.9 })],
      { kind: 'xuan-red', widthMm: 200, heightMm: 200 }, { kind: 'half', axis: 'v' });
    assert(r.report.necks.length >= 1, 'C 细连接检查', 'C3 近断刀检出细连接', `necks=${r.report.necks.length}`);
  }
  {
    const r = checkWith([makePath('hole', circle(55, 100, 12, 40))],
      { kind: 'xuan-red', widthMm: 200, heightMm: 200 }, { kind: 'half', axis: 'v' });
    assert(r.report.holes.length === 2, 'C 镂空统计', 'C4 对折刻孔展开为 2 孔', `holes=${r.report.holes.length}`);
    assert(r.report.fragments.length === 0, 'C 镂空统计', 'C4 刻孔不产生碎片');
  }
  {
    const r = checkWith([makePath('cut', circle(42, 38, 10, 40), { closed: true })],
      { kind: 'xuan-red', widthMm: 200, heightMm: 200 }, { kind: 'mi' });
    assert(r.report.fragments.length >= 8, 'C 断连检查', 'C5 米字闭合剪圆检出 8 落瓣', `fragments=${r.report.fragments.length}`);
  }
  {
    const paper: PaperSpec = { kind: 'xuan-red', widthMm: 200, heightMm: 200 };
    const map = buildFoldMap(paper, { kind: 'half', axis: 'v' });
    const unfolded = unfoldAll([makePath('hole', circle(50, 100, 20, 40))], map);
    const mask = rasterizeUnfolded(200, 200, unfolded, { maxGridPx: 400 });
    const topo = analyzeTopology(mask);
    assert(topo.holes.length === 2, 'C 分辨率鲁棒', 'C6 低分辨率仍检出 2 孔', `holes=${topo.holes.length}`);
  }

  // D. 种子审计
  const seedAudit: SelftestResult['seedAudit'] = [];
  for (const w of SEED_WORKS) {
    const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const { report } = checkArtwork(w);
    const ms = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
    seedAudit.push({ id: w.id, name: w.name, verdict: report.verdict, fragments: report.fragments.length, necks: report.necks.length, holes: report.holes.length, issues: report.issues.length, ms });
    const exp = w.expect ?? {};
    if (exp.verdict) assert(report.verdict === exp.verdict, 'D 种子审计', `${w.id} 判定=${exp.verdict}`, `实际 ${report.verdict}`);
    if (exp.minFragments !== undefined) assert(report.fragments.length >= exp.minFragments, 'D 种子审计', `${w.id} 碎片>=${exp.minFragments}`, `实际 ${report.fragments.length}`);
    if (exp.minNecks !== undefined) assert(report.necks.length >= exp.minNecks, 'D 种子审计', `${w.id} 细桥>=${exp.minNecks}`, `实际 ${report.necks.length}`);
    if (exp.minHoles !== undefined) assert(report.holes.length >= exp.minHoles, 'D 种子审计', `${w.id} 孔>=${exp.minHoles}`, `实际 ${report.holes.length}`);
    if (exp.minIssues !== undefined) assert(report.issues.length >= exp.minIssues, 'D 种子审计', `${w.id} 问题>=${exp.minIssues}`, `实际 ${report.issues.length}`);
  }

  return { pass, fail, lines, seedAudit };
}
