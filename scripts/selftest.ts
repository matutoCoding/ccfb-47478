/**
 * 核心引擎自检 Node 入口：npm run test:core
 * 实际断言逻辑在 src/core/selftest.ts（教学页也复用同一套）。
 */
import { runSelfTests } from '../src/core/selftest';

const r = runSelfTests();

console.log('=== D. 20 个种子作品审计 ===');
for (const s of r.seedAudit) {
  console.log(`  ${s.id} ${s.name.padEnd(16, '　')} 判定=${s.verdict.padEnd(7)} 碎片=${s.fragments} 细桥=${s.necks} 孔=${s.holes} 问题=${s.issues} (${s.ms}ms)`);
}
const fails = r.lines.filter((l) => !l.ok);
console.log(`\n========== 自检结果: ${r.pass} 通过, ${r.fail} 失败 ==========`);
if (fails.length) {
  console.error('失败项:');
  for (const f of fails) console.error(`  ✗ [${f.group}] ${f.name}${f.detail ? ` — ${f.detail}` : ''}`);
  process.exit(1);
}
