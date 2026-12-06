/** 页面二：折法 —— 对折 / 三折 / 米字折 的图解、方向与映射说明 */
import { h, toast } from '../ui/dom';
import { store } from '../state';
import { buildFoldMap, foldedPacketSize } from '../core/fold';
import type { FoldKind, FoldSpec } from '../core/types';

function txt(x: number, y: number, s: string, size = 9, fill = '#6b6155', anchor = 'middle', weight = '400'): string {
  return `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="${anchor}" font-weight="${weight}" font-family="Microsoft YaHei,SimSun,sans-serif">${s}</text>`;
}

function diagramSVG(kind: FoldKind, axis: 'v' | 'h'): string {
  const paper = 'fill="#fdf6e7" stroke="#b9a98c" stroke-width="1.2"';
  const crease = 'stroke="#c8201f" stroke-width="1.4" stroke-dasharray="4 3"';
  const arrow = 'stroke="#c8201f" stroke-width="1.3" fill="none" marker-end="url(#arr)';
  const defs = `<defs><marker id="arr" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto"><path d="M0,0 L6,3.5 L0,7 Z" fill="#c8201f"/></marker></defs>`;

  if (kind === 'half' && axis === 'v') {
    return `<svg viewBox="0 0 220 150" xmlns="http://www.w3.org/2000/svg">${defs}
      <rect x="14" y="18" width="86" height="114" rx="3" ${paper}/>
      <line x1="57" y1="18" x2="57" y2="132" ${crease}/>
      <path d="M30 60 Q48 52 55 70" ${arrow}/>
      ${txt(57, 146, '展开纸（竖折痕居中）', 9)}
      <text x="108" y="80" font-size="18" fill="#b0832f" text-anchor="middle">→</text>
      <rect x="132" y="18" width="43" height="114" rx="3" fill="#fbeae7" stroke="#c8201f" stroke-width="1.4"/>
      <line x1="132" y1="18" x2="132" y2="132" stroke="#c8201f" stroke-width="2"/>
      <line x1="175" y1="24" x2="175" y2="126" stroke="#b9a98c" stroke-width="1" stroke-dasharray="2 2"/>
      <line x1="171" y1="24" x2="171" y2="126" stroke="#b9a98c" stroke-width="1" stroke-dasharray="2 2"/>
      ${txt(153, 146, '纸包 W/2 × H · 2 层', 9)}
      ${txt(128, 16, '折痕', 8, '#c8201f', 'end', '700')}
    </svg>`;
  }
  if (kind === 'half' && axis === 'h') {
    return `<svg viewBox="0 0 220 150" xmlns="http://www.w3.org/2000/svg">${defs}
      <rect x="28" y="16" width="164" height="62" rx="3" ${paper}/>
      <line x1="28" y1="47" x2="192" y2="47" ${crease}/>
      <path d="M90 30 Q104 40 108 45" ${arrow}/>
      ${txt(110, 92, '展开纸（横折痕居中）', 9)}
      <text x="110" y="108" font-size="16" fill="#b0832f" text-anchor="middle">↓</text>
      <rect x="80" y="112" width="60" height="30" rx="3" fill="#fbeae7" stroke="#c8201f" stroke-width="1.4"/>
      <line x1="80" y1="112" x2="140" y2="112" stroke="#c8201f" stroke-width="2"/>
      ${txt(110, 150, '纸包 W × H/2 · 2 层', 9)}
    </svg>`;
  }
  if (kind === 'third' && axis === 'v') {
    return `<svg viewBox="0 0 220 150" xmlns="http://www.w3.org/2000/svg">${defs}
      <rect x="12" y="16" width="96" height="116" rx="3" ${paper}/>
      <line x1="44" y1="16" x2="44" y2="132" ${crease}/>
      <line x1="76" y1="16" x2="76" y2="132" ${crease}/>
      <path d="M26 58 Q38 50 42 66" ${arrow}/>
      <path d="M94 58 Q82 50 78 66" ${arrow}/>
      ${txt(60, 146, '三等分（两条折痕）', 9)}
      <text x="118" y="80" font-size="18" fill="#b0832f" text-anchor="middle">→</text>
      <rect x="140" y="16" width="32" height="116" rx="3" fill="#fbeae7" stroke="#c8201f" stroke-width="1.4"/>
      <line x1="140" y1="16" x2="140" y2="132" stroke="#c8201f" stroke-width="2"/>
      <line x1="172" y1="16" x2="172" y2="132" stroke="#c8201f" stroke-width="2"/>
      <line x1="148" y1="22" x2="148" y2="126" stroke="#b9a98c" stroke-width="1"/>
      <line x1="156" y1="22" x2="156" y2="126" stroke="#b9a98c" stroke-width="1"/>
      <line x1="164" y1="22" x2="164" y2="126" stroke="#b9a98c" stroke-width="1"/>
      ${txt(156, 146, '纸包 W/3 × H · 3 层', 9)}
    </svg>`;
  }
  if (kind === 'third' && axis === 'h') {
    return `<svg viewBox="0 0 220 150" xmlns="http://www.w3.org/2000/svg">${defs}
      <rect x="20" y="14" width="180" height="60" rx="3" ${paper}/>
      <line x1="20" y1="34" x2="200" y2="34" ${crease}/>
      <line x1="20" y1="54" x2="200" y2="54" ${crease}/>
      ${txt(110, 88, '三等分（两条横折痕）', 9)}
      <text x="110" y="104" font-size="16" fill="#b0832f" text-anchor="middle">↓</text>
      <rect x="70" y="108" width="80" height="30" rx="3" fill="#fbeae7" stroke="#c8201f" stroke-width="1.4"/>
      <line x1="70" y1="108" x2="150" y2="108" stroke="#c8201f" stroke-width="2"/>
      <line x1="70" y1="138" x2="150" y2="138" stroke="#c8201f" stroke-width="2"/>
      ${txt(110, 150, '纸包 W × H/3 · 3 层', 9)}
    </svg>`;
  }
  // 米字折
  return `<svg viewBox="0 0 220 150" xmlns="http://www.w3.org/2000/svg">${defs}
    <rect x="14" y="10" width="120" height="120" rx="3" ${paper}/>
    <polygon points="74,70 74,10 14,10" fill="rgba(200,32,31,0.20)" stroke="none"/>
    <line x1="74" y1="10" x2="74" y2="130" ${crease}/>
    <line x1="14" y1="70" x2="134" y2="70" ${crease}/>
    <line x1="14" y1="10" x2="134" y2="130" ${crease}/>
    <line x1="134" y1="10" x2="14" y2="130" ${crease}/>
    <circle cx="74" cy="70" r="2.6" fill="#c8201f"/>
    ${txt(74, 146, '米字四痕 · 八等分', 9)}
    <text x="146" y="74" font-size="16" fill="#b0832f" text-anchor="middle">→</text>
    <polygon points="160,110 206,110 160,64" fill="#fbeae7" stroke="#c8201f" stroke-width="1.6"/>
    <line x1="160" y1="64" x2="160" y2="110" stroke="#c8201f" stroke-width="2"/>
    <line x1="160" y1="110" x2="206" y2="110" stroke="#b9a98c" stroke-width="1.2"/>
    <line x1="160" y1="64" x2="206" y2="110" stroke="#c8201f" stroke-width="1.6" stroke-dasharray="4 3"/>
    ${txt(183, 126, '1/8 直角楔 · 8 层', 9)}
    ${txt(183, 140, 'D4 对称', 8, '#c8201f', 'middle', '700')}
  </svg>`;
}

const FOLD_META: { kind: FoldKind; name: string; summary: string; points: string[] }[] = [
  {
    kind: 'half',
    name: '对折',
    summary: '沿中线把纸对折合拢，2 层叠切。贴折痕画半形，展开即成左右镜像的完整图案。',
    points: ['2 层镜像对称', '折痕处刀路自动相接', '支持竖折 / 横折'],
  },
  {
    kind: 'third',
    name: '三折',
    summary: '把纸三等分后两侧向中折成纸包，3 层叠切。一条刀路展开为三列连续纹样，两条折痕处镜像相接。',
    points: ['3 层三等分', '三条面板依次映射', '适合花边、窗棂、立柱'],
  },
  {
    kind: 'mi',
    name: '米字折',
    summary: '横、竖、双对角四条折痕把正方形分成八个全等直角楔，叠成一个三角纸包共 8 层，展开为 D4 八面对称团花。',
    points: ['8 层 D4 对称', '必须使用正方形纸', '团花、雪花、窗花首选'],
  },
];

export function mountFold(root: HTMLElement): () => void {
  const page = h('div', { class: 'page' });
  root.appendChild(page);
  page.appendChild(h('div', { class: 'page-head' },
    h('div', {},
      h('h1', {}, '折法'),
      h('div', { class: 'desc' }, '折法决定折叠包坐标到展开纸的映射。系统为每种折法构造精确的反射/旋转仿射变换，你在折好的纸包上画的每一条线，都会按层数原样映射到展开图——不存在人工对位误差。'),
    ),
    h('div', { class: 'page-actions' },
      h('button', { class: 'btn btn-primary', onClick: () => (location.hash = '#/cut') }, '进入刻剪 →'),
    ),
  ));

  const currentBar = h('div', { class: 'panel', style: { marginBottom: '18px' } });
  page.appendChild(currentBar);

  const grid = h('div', { class: 'fold-grid' });
  page.appendChild(grid);
  const diagContainers = new Map<FoldKind, HTMLDivElement>();
  const cards = new Map<FoldKind, HTMLElement>();
  const axisSegs = new Map<FoldKind, HTMLDivElement>();

  for (const meta of FOLD_META) {
    const diag = h('div', { class: 'fold-diagram', html: diagramSVG(meta.kind, 'v') });
    diagContainers.set(meta.kind, diag);

    const card = h('div', { class: 'fold-card', onClick: () => selectFold(meta.kind) },
      diag,
      h('div', { class: 'fold-info' },
        h('h3', {}, meta.name, h('span', { class: 'tag red fold-layer-tag' }, '')),
        h('p', {}, meta.summary),
        h('div', { class: 'fold-tags' }, meta.points.map((p) => h('span', { class: 'tag' }, p))),
        meta.kind === 'mi'
          ? h('div', { class: 'fold-axis-row' }, h('span', { class: 'small muted' }, '米字折自动使用正方形纸（取宽高较小值）'))
          : (() => {
              const seg = h('div', { class: 'seg fold-axis-seg' });
              axisSegs.set(meta.kind, seg);
              seg.appendChild(h('button', {
                class: 'seg-btn', 'data-axis': 'v',
                onClick: (e: Event) => { e.stopPropagation(); setAxis(meta.kind, 'v'); },
              }, '竖折'));
              seg.appendChild(h('button', {
                class: 'seg-btn', 'data-axis': 'h',
                onClick: (e: Event) => { e.stopPropagation(); setAxis(meta.kind, 'h'); },
              }, '横折'));
              return h('div', { class: 'fold-axis-row' }, seg);
            })(),
      ),
    );
    cards.set(meta.kind, card);
    grid.appendChild(card);
  }

  const explain = h('section', { class: 'panel', style: { marginTop: '18px' } },
    h('div', { class: 'panel-head' }, h('h2', {}, '映射原理：为什么展开图与折叠剪线一一对应')),
    h('div', { class: 'panel-body', style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '18px' } },
      h('div', {},
        h('p', { style: { marginTop: 0 } }, '所有剪/刻路径只保存在「折叠包毫米坐标」中。选择折法后，引擎为每个叠层生成一个等距仿射变换 Tᵢ（线性部分均为 ±1 的正交矩阵，只含反射/旋转/平移，不缩放）。'),
        h('p', {}, '展开时对同一份路径顶点逐一施加全部 Tᵢ：对折产生 2 份镜像副本，三折产生 3 份，米字折产生 8 份 D4 对称副本。WebGL 预览、断连检查、SVG 打印稿调用的是同一个展开结果，因此不会出现「屏幕上对、检查时错、打印时偏」。'),
      ),
      h('div', { class: 'small muted', style: { background: 'var(--paper)', border: '1px solid var(--line)', borderRadius: '10px', padding: '14px 16px', fontFamily: 'ui-monospace,Consolas,monospace', lineHeight: 1.9 } },
        '对折竖折 T₀: (u,v) → (W/2 + u, v)\n对折竖折 T₁: (u,v) → (W/2 − u, v)\n三折竖折: (u,v) → (L+u, v) / (L−u, v) / (3L−u, v)，L=W/3\n米字折: 8 个 D4 正交变换 ∘ 楔区映射 (u,v)→(S/2−u, v)\n折痕处同一点在相邻层映射到同一坐标，接缝严格重合。',
      ),
    ),
  );
  page.appendChild(explain);

  function selectFold(kind: FoldKind) {
    const art = store.current();
    if (!art) { toast('请先新建或选择作品', 'err'); return; }
    const axis: 'v' | 'h' = art.fold.kind === kind ? (art.fold.axis ?? 'v') : 'v';
    store.mutateCurrent((a) => {
      const spec: FoldSpec = { kind, axis: kind === 'mi' ? undefined : axis };
      a.fold = spec;
      if (kind === 'mi') {
        const s = Math.max(120, Math.min(a.paper.widthMm, a.paper.heightMm));
        a.paper.widthMm = s;
        a.paper.heightMm = s;
      }
    });
    if (kind === 'mi') toast('米字折已同步为正方形纸', 'ok');
    else toast(`已选择「${FOLD_META.find((m) => m.kind === kind)!.name}·${axis === 'v' ? '竖折' : '横折'}」`, 'ok');
  }

  function setAxis(kind: FoldKind, axis: 'v' | 'h') {
    const art = store.current();
    if (!art || art.fold.kind !== kind) return;
    store.mutateCurrent((a) => { a.fold = { kind, axis }; });
  }

  function refresh() {
    const art = store.current();
    currentBar.innerHTML = '';
    if (!art) {
      currentBar.appendChild(h('div', { class: 'panel-body', style: { textAlign: 'center', padding: '28px' } },
        h('p', { class: 'muted' }, '还没有当前作品。'),
        h('button', { class: 'btn btn-primary', onClick: async () => { await store.createWork(); refresh(); } }, '新建作品'),
      ));
      return;
    }
    const map = buildFoldMap(art.paper, art.fold);
    const pkt = foldedPacketSize(art.paper, art.fold);
    currentBar.appendChild(h('div', { class: 'panel-body row' },
      h('span', { class: 'tag red' }, art.name),
      h('strong', {}, '当前折法：'),
      h('span', { style: { fontFamily: 'var(--font-song)', fontSize: '16px', color: 'var(--red-deep)', fontWeight: 700 } }, map.symmetryLabel),
      h('span', { class: 'spacer' }),
      h('span', { class: 'muted small' }, `纸包 ${pkt.w.toFixed(0)}×${pkt.h.toFixed(0)}mm · ${map.layerCount} 层`),
    ));
    for (const meta of FOLD_META) {
      const selected = art.fold.kind === meta.kind;
      cards.get(meta.kind)!.classList.toggle('selected', selected);
      const axis = meta.kind === 'mi' ? 'v' : (art.fold.axis ?? 'v');
      diagContainers.get(meta.kind)!.innerHTML = diagramSVG(meta.kind, axis);
      const tag = cards.get(meta.kind)!.querySelector('.fold-layer-tag') as HTMLElement;
      tag.textContent = `${map.layerCount} 层`;
      const seg = axisSegs.get(meta.kind);
      if (seg) for (const b of seg.querySelectorAll<HTMLButtonElement>('.seg-btn')) b.classList.toggle('active', b.dataset.axis === axis);
    }
  }

  const unsub = store.subscribe(refresh);
  refresh();
  return () => unsub();
}
