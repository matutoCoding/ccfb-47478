/** 页面六：教学 —— 工艺课程、折叠映射对照、引擎自检、20 测试案例导览 */
import { h } from '../ui/dom';
import { store } from '../state';
import { runSelfTests, type SelftestResult } from '../core/selftest';
import { buildFoldMap, unfoldAll } from '../core/fold';
import { circle } from '../core/geometry';
import { SEED_WORKS } from '../core/seeds';
import type { FoldKind } from '../core/types';

function mappingDemoSVG(kind: FoldKind): string {
  const paper = { kind: 'xuan-red' as const, widthMm: 200, heightMm: 200 };
  const fold = kind === 'half' ? { kind: 'half' as const, axis: 'v' as const }
    : kind === 'third' ? { kind: 'third' as const, axis: 'v' as const }
      : { kind: 'mi' as const };
  const map = buildFoldMap(paper, fold);
  const sample = kind === 'mi'
    ? circle(42, 40, 8, 28)
    : kind === 'third'
      ? circle(map.packet.w / 2, 100, 8, 28)
      : circle(map.packet.w / 2 + 5, 100, 10, 28);
  const paths = unfoldAll([{ id: 'demo', tool: 'hole', points: sample, closed: true, kerfMm: 0.5 }], map);
  const S = 240;
  const scale = S / 200;
  const X = (x: number) => (x * scale).toFixed(1);
  const Y = (y: number) => (y * scale).toFixed(1);
  const creases = map.creases.map((c) => `<line x1="${X(c.x1)}" y1="${Y(c.y1)}" x2="${X(c.x2)}" y2="${Y(c.y2)}" stroke="#c9b18a" stroke-width="1" stroke-dasharray="4 3"/>`).join('');
  const cuts = paths.map((p) => {
    const pts = p.points.map((q) => `${X(q.x)},${Y(q.y)}`).join(' ');
    return `<polygon points="${pts}" fill="rgba(200,32,31,0.16)" stroke="#c8201f" stroke-width="1.4"/>`;
  }).join('');
  return `<svg viewBox="0 0 ${S} ${S}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto">
    <rect x="0" y="0" width="${S}" height="${S}" rx="8" fill="#fdf6e7" stroke="#b9a98c"/>
    ${creases}${cuts}
  </svg>`;
}

const LESSONS: { title: string; icon: string; body: string[]; tip?: string }[] = [
  {
    title: '一、认识纸样与尺寸',
    icon: '纸',
    body: ['红宣纤维长、韧性好、吃刀不毛边，逆光呈暖红透射，是传统窗花与团花的首选。', '蜡光纸表面有蜡质光泽、挺括光滑，刻线更利落，透光均匀明亮，适合精细纹样。', '尺寸按毫米设置；米字折必须用正方形纸，系统会自动同步宽高。'],
    tip: '初学者建议先用 200×200mm 红宣，刀路间距留 3mm 以上。',
  },
  {
    title: '二、三种折法怎么选',
    icon: '折',
    body: ['对折：2 层镜像，适合对称的花、心、蝴蝶、鱼；贴折痕画半形即可。', '三折：3 层三等分连续纹样，适合花边、窗棂、立柱、横带。', '米字折：8 层 D4 对称，适合团花、雪花、八瓣花；纸必须为正方形。'],
    tip: '折得越多层，一条刀路复制越多——先在脑子里数清楚展开后的副本数。',
  },
  {
    title: '三、剪线与刻孔的区别',
    icon: '剪',
    body: ['剪线是开放走刀的缝隙，用「剪线」工具绘制；贯通纸边的剪线会把纸分开。', '刻孔是闭合环，用「刻孔」工具绘制，环内材料整块剔除，形成透光孔。', '闭合的剪线圈不会自动剔除圈内纸，展开后圈芯会成为独立碎片——想镂空请用刻孔。'],
    tip: '经典「贴折痕画半形」：把半轮廓的直边压在折痕上并用刻孔，展开即成完整对称孔。',
  },
  {
    title: '四、展开对应原理',
    icon: '映',
    body: ['系统把每种折法建模为若干精确的反射/旋转仿射变换，折叠包上的每个点都有确定的展开像。', '同一条路径被施加全部层变换：对折 2 份、三折 3 份、米字 8 份，折痕处坐标严格重合。', '预览、断连检查、SVG 打印共用同一展开结果，不存在多套坐标导致的错位。'],
    tip: '教学页下方的「引擎自检」会自动校验映射不变量与 20 个案例。',
  },
  {
    title: '五、断连与细连接检查',
    icon: '查',
    body: ['断开碎片：对展开纸做连通域分析，最大域为主纸体，其余纸域即会脱落的碎片（含面积与位置）。', '太细连接：对纸掩膜做精确距离变换，找出宽度低于阈值（默认 2mm）且连接两个厚区的窄桥，并实测最窄宽度。', '检查在高分辨率栅格找碎片/孔，在粗栅格找细桥以抑制剪线交汇点的毛刺；阈值可在预览页调节。'],
    tip: '危险级（<0.9mm）标红，偏细级标黄；点击发现项可镜头定位。',
  },
  {
    title: '六、逆光贴窗与打印',
    icon: '光',
    body: ['预览页切换「贴窗逆光」：着色器按材质模拟红调透射与刀口散射，剪缝/刻孔透出窗光。', '「导出剪线稿」生成毫米坐标 SVG，含展开刀路、折痕与图例；打印选 100% 实际大小即等大。', '作品自动存入浏览器 IndexedDB，作品库支持复制改版、搜索筛选与删除。'],
    tip: '课堂演示可打开逆光模式，让学员直观看到哪些地方透光、哪些纸桥过窄。',
  },
];

export function mountLearn(root: HTMLElement): () => void {
  const page = h('div', { class: 'page' });
  root.appendChild(page);

  page.appendChild(h('div', { class: 'learn-hero' },
    h('h1', {}, '剪纸工坊 · 教学'),
    h('p', {}, '从选纸、折叠、下刀到展开检查的完整工作流。系统内置 20 个测试作品（含 6 个典型故障/风险案例），并提供可在浏览器内运行的引擎自检——折叠映射不错位、断连检查不漏，是这个工具的底线。'),
  ));

  const lessonGrid = h('div', { class: 'lesson-grid' });
  for (let i = 0; i < LESSONS.length; i++) {
    const l = LESSONS[i];
    lessonGrid.appendChild(h('section', { class: 'panel lesson-card' },
      h('div', { class: 'lesson-num' }, l.icon),
      h('div', { style: { minWidth: 0 } },
        h('h3', {}, l.title),
        h('ul', {}, l.body.map((b) => h('li', {}, b))),
        l.tip ? h('div', { class: 'tag red', style: { marginTop: '2px' } }, `★ ${l.tip}`) : null,
      ),
    ));
  }
  page.appendChild(lessonGrid);

  // 映射对照
  const mapPanel = h('section', { class: 'panel', style: { marginTop: '18px' } },
    h('div', { class: 'panel-head' }, h('h2', {}, '折叠映射对照（同一圆孔在三种折法下的展开）'), h('span', { class: 'sub' }, '红色为展开后的全部层副本')),
    h('div', { class: 'panel-body', style: { display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: '16px' } },
      h('div', {}, h('div', { html: mappingDemoSVG('half') }), h('div', { class: 'small muted', style: { textAlign: 'center', marginTop: '6px' } }, '对折 · 2 份镜像')),
      h('div', {}, h('div', { html: mappingDemoSVG('third') }), h('div', { class: 'small muted', style: { textAlign: 'center', marginTop: '6px' } }, '三折 · 3 份三等分')),
      h('div', {}, h('div', { html: mappingDemoSVG('mi') }), h('div', { class: 'small muted', style: { textAlign: 'center', marginTop: '6px' } }, '米字折 · 8 份 D4')),
    ),
  );
  page.appendChild(mapPanel);

  // 引擎自检
  const testBox = h('div', { class: 'selftest-box', id: 'selftestBox' }, '点击下方按钮运行引擎自检…');
  const testPanel = h('section', { class: 'panel', style: { marginTop: '18px' } },
    h('div', { class: 'panel-head' },
      h('h2', {}, '引擎自检（映射不变量 · 合成夹具 · 20 种子审计）'),
      h('button', { class: 'btn btn-sm btn-primary', id: 'runTest' }, '运行自检'),
    ),
    h('div', { class: 'panel-body' }, testBox),
  );
  page.appendChild(testPanel);

  // 案例导览
  const caseGrid = h('div', { class: 'case-grid', id: 'caseGrid' });
  const casePanel = h('section', { class: 'panel', style: { marginTop: '18px' } },
    h('div', { class: 'panel-head' }, h('h2', {}, '20 个测试作品导览'), h('span', { class: 'sub' }, '点击卡片打开（故障/风险案例直达预览检查）')),
    h('div', { class: 'panel-body' }, caseGrid),
  );
  page.appendChild(casePanel);

  let lastResult: SelftestResult | null = null;
  function renderCases(r: SelftestResult) {
    caseGrid.innerHTML = '';
    for (const seed of SEED_WORKS) {
      const audit = r.seedAudit.find((a) => a.id === seed.id);
      const verdict = audit?.verdict ?? 'ok';
      const color = verdict === 'ok' ? 'var(--ok)' : verdict === 'warning' ? 'var(--warn)' : 'var(--danger)';
      const label = verdict === 'ok' ? '通过' : verdict === 'warning' ? '告警' : '风险';
      const isProblem = seed.tags.some((t) => t.includes('故障') || t.includes('风险') || t.includes('精细'));
      const card = h('div', {
        class: 'case-card',
        onClick: () => {
          store.setCurrent(seed.id);
          location.hash = isProblem ? '#/preview' : '#/cut';
        },
      },
        h('div', { class: 'case-id' }, seed.id),
        h('h4', {}, seed.name),
        h('div', { class: 'case-verdict', style: { color } }, `● ${label}${audit ? ` · 碎片${audit.fragments} 细桥${audit.necks} 孔${audit.holes}` : ''}`),
      );
      caseGrid.appendChild(card);
    }
  }

  function runTests() {
    testBox.textContent = '正在运行（约 1–3 秒）…';
    const btn = testPanel.querySelector('#runTest') as HTMLButtonElement;
    btn.disabled = true;
    setTimeout(() => {
      try {
        const r = runSelfTests();
        lastResult = r;
        const lines: string[] = [];
        lines.push(`自检结果：${r.pass} 通过 / ${r.fail} 失败`);
        let lastGroup = '';
        for (const l of r.lines) {
          if (l.group !== lastGroup) { lines.push(`\n【${l.group}】`); lastGroup = l.group; }
          lines.push(`${l.ok ? '✓' : '✗'} ${l.name}${l.detail ? ` — ${l.detail}` : ''}`);
        }
        lines.push('\n【20 种子审计】');
        for (const a of r.seedAudit) {
          lines.push(`${a.id} ${a.name.padEnd(14, '　')} ${a.verdict.padEnd(7)} 碎片=${a.fragments} 细桥=${a.necks} 孔=${a.holes} 问题=${a.issues} (${a.ms}ms)`);
        }
        testBox.textContent = lines.join('\n');
        // 着色：用 innerHTML 重绘
        testBox.innerHTML = '';
        for (const l of r.lines) {
          if (l.group !== lastGroup) { /* group headers rendered below via lines? keep simple: append colored lines */ }
        }
        const pre = document.createElement('div');
        pre.style.whiteSpace = 'pre-wrap';
        pre.textContent = lines.join('\n');
        // 简单着色：重建带 span 的版本成本高，直接用等宽文本 + 顶部结果条
        testBox.appendChild(pre);
        renderCases(r);
        if (r.fail === 0) {
          const banner = h('div', { class: 'verdict-banner verdict-ok', style: { marginBottom: '12px' } },
            h('div', { class: 'v-icon' }, '✓'),
            h('div', {}, h('h3', {}, `全部 ${r.pass} 项断言通过`), h('p', {}, '折叠映射不变量、一一对应、断连/细桥/孔检查与 20 种子预期全部一致。')),
          );
          testPanel.querySelector('.panel-body')!.insertBefore(banner, testBox);
          setTimeout(() => banner.remove(), 12000);
        }
      } catch (e) {
        testBox.textContent = `自检运行出错：${(e as Error).message}`;
      } finally {
        btn.disabled = false;
      }
    }, 60);
  }
  (testPanel.querySelector('#runTest') as HTMLButtonElement).addEventListener('click', runTests);

  // 首次进入自动运行一次（案例卡片依赖结果；失败也不阻塞页面）
  runTests();

  const unsub = store.subscribe(() => { /* 案例数据来自自检，无需随 store 重绘 */ });
  return () => unsub();
}
