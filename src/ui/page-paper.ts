/** 页面一：纸样 —— 纸张材质选择、尺寸设置、折后尺寸预览 */
import { h, toast } from '../ui/dom';
import { store } from '../state';
import { foldedPacketSize } from '../core/fold';
import type { PaperKind } from '../core/types';

const PAPERS: { kind: PaperKind; name: string; desc: string; meta: string }[] = [
  {
    kind: 'xuan-red',
    name: '红宣（大红宣纸）',
    desc: '纤维明显、吸墨吃刀、哑光柔韧；逆光呈温暖的朱红色透射，最适合传统窗花与团花。',
    meta: '透光：暖红 · 质感：纤维哑光',
  },
  {
    kind: 'wax-red',
    name: '蜡光纸（亮光红纸）',
    desc: '纸面经蜡光处理、光滑挺括、色彩浓亮；刻剪边缘利落，逆光透光均匀明亮，适合精细纹样。',
    meta: '透光：匀亮 · 质感：光滑光泽',
  },
];

const SIZE_PRESETS: { label: string; w: number; h: number }[] = [
  { label: '方形 200×200', w: 200, h: 200 },
  { label: '大方 240×240', w: 240, h: 240 },
  { label: 'A4 210×297', w: 210, h: 297 },
  { label: '长条 120×300', w: 120, h: 300 },
];

export function mountPaper(root: HTMLElement): () => void {
  const page = h('div', { class: 'page' });
  root.appendChild(page);

  const head = h('div', { class: 'page-head' },
    h('div', {},
      h('h1', {}, '纸样'),
      h('div', { class: 'desc' }, '选择纸张材质与成品尺寸（毫米）。纸样设置作用于当前作品，随后到「折法」选择折叠方式，再进入「刻剪」下刀。'),
    ),
    h('div', { class: 'page-actions' },
      h('button', {
        class: 'btn btn-primary',
        onClick: async () => {
          const art = await store.createWork();
          toast(`已新建作品「${art.name}」`, 'ok');
          location.hash = '#/cut';
        },
      }, '＋ 新建作品'),
      h('button', { class: 'btn', onClick: () => (location.hash = '#/cut') }, '去刻剪 →'),
    ),
  );
  page.appendChild(head);

  const currentBar = h('div', { class: 'panel', style: { marginBottom: '18px' } });
  page.appendChild(currentBar);

  const paperGrid = h('div', { class: 'paper-grid' });
  page.appendChild(h('section', { class: 'panel', style: { marginBottom: '18px' } },
    h('div', { class: 'panel-head' }, h('h2', {}, '① 纸张材质'), h('span', { class: 'sub' }, '两种非遗剪纸常用红纸，透光模型分别标定')),
    h('div', { class: 'panel-body' }, paperGrid),
  ));

  const sizePanel = h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('h2', {}, '② 纸张尺寸'), h('span', { class: 'sub' }, '单位 mm，可自定义 20–600')),
    h('div', { class: 'panel-body' },
      h('div', { class: 'row', style: { marginBottom: '14px' } },
        SIZE_PRESETS.map((p) =>
          h('button', {
            class: 'btn btn-sm size-preset',
            dataset: { w: String(p.w), h: String(p.h) },
            onClick: () => applySize(p.w, p.h),
          }, p.label),
        ),
      ),
      h('div', { class: 'grid-2', style: { gap: '14px' } },
        h('div', { class: 'field' },
          h('label', { id: 'wLabel' }, '纸宽 W (mm)'),
          h('input', { class: 'input', id: 'widthInput', type: 'number', min: '20', max: '600', step: '1' }),
          h('span', { class: 'hint', id: 'wHint' }, ''),
        ),
        h('div', { class: 'field' },
          h('label', { id: 'hLabel' }, '纸高 H (mm)'),
          h('input', { class: 'input', id: 'heightInput', type: 'number', min: '20', max: '600', step: '1' }),
          h('span', { class: 'hint' }, '米字折必须为正方形，选择米字折时会自动同步宽高。'),
        ),
      ),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-primary', id: 'applySizeBtn' }, '应用尺寸'),
        h('div', { class: 'muted small', id: 'packetInfo' }),
      ),
    ),
  );
  page.appendChild(sizePanel);

  // 纸张卡片
  const cards = new Map<PaperKind, HTMLElement>();
  for (const p of PAPERS) {
    const card = h('div', {
      class: 'paper-card',
      onClick: () => {
        const art = store.current();
        if (!art) return;
        store.mutateCurrent((a) => { a.paper.kind = p.kind; });
        toast(`已选用「${p.name}」`, 'ok');
      },
    },
      h('div', { class: `paper-swatch ${p.kind}` }),
      h('div', { class: 'paper-check' }, '✓'),
      h('h3', {}, p.name),
      h('div', { class: 'p-desc' }, p.desc),
      h('div', { class: 'p-meta' }, p.meta),
    );
    cards.set(p.kind, card);
    paperGrid.appendChild(card);
  }

  const widthInput = sizePanel.querySelector('#widthInput') as HTMLInputElement;
  const heightInput = sizePanel.querySelector('#heightInput') as HTMLInputElement;
  const wLabel = sizePanel.querySelector('#wLabel') as HTMLLabelElement;
  const hLabel = sizePanel.querySelector('#hLabel') as HTMLLabelElement;
  const packetInfo = sizePanel.querySelector('#packetInfo') as HTMLDivElement;
  const wHint = sizePanel.querySelector('#wHint') as HTMLSpanElement;

  function applySize(w: number, h: number) {
    const art = store.current();
    if (!art) { toast('请先新建或选择作品', 'err'); return; }
    w = Math.max(20, Math.min(600, Math.round(w)));
    h = Math.max(20, Math.min(600, Math.round(h)));
    if (art.fold.kind === 'mi') { w = Math.min(w, h); h = w; }
    store.mutateCurrent((a) => { a.paper.widthMm = w; a.paper.heightMm = h; });
    toast(`尺寸已设为 ${w} × ${h} mm`, 'ok');
  }

  sizePanel.querySelector('#applySizeBtn')!.addEventListener('click', () => {
    applySize(Number(widthInput.value) || 200, Number(heightInput.value) || 200);
  });
  widthInput.addEventListener('change', () => applySize(Number(widthInput.value) || 200, Number(heightInput.value) || 200));
  heightInput.addEventListener('change', () => applySize(Number(widthInput.value) || 200, Number(heightInput.value) || 200));

  function refresh() {
    const art = store.current();
    currentBar.innerHTML = '';
    if (!art) {
      currentBar.appendChild(h('div', { class: 'panel-body', style: { textAlign: 'center', padding: '34px' } },
        h('p', { class: 'muted', style: { marginBottom: '14px' } }, '还没有当前作品。'),
        h('button', { class: 'btn btn-primary', onClick: async () => { await store.createWork(); location.hash = '#/paper'; } }, '新建第一件作品'),
      ));
      for (const c of cards.values()) c.classList.remove('selected');
      return;
    }
    currentBar.appendChild(h('div', { class: 'panel-body row' },
      h('span', { class: 'tag red' }, art.origin === 'seed' ? '内置测试作品' : '我的作品'),
      h('strong', { style: { fontFamily: 'var(--font-song)', fontSize: '17px' } }, art.name),
      h('span', { class: 'muted small' }, `当前纸样：${PAPERS.find((p) => p.kind === art.paper.kind)?.name ?? art.paper.kind} · ${art.paper.widthMm}×${art.paper.heightMm}mm`),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn btn-sm', onClick: () => (location.hash = '#/gallery') }, '从作品库切换'),
    ));
    for (const [kind, card] of cards) card.classList.toggle('selected', art.paper.kind === kind);
    const isMi = art.fold.kind === 'mi';
    wLabel.textContent = isMi ? '正方形边长 S (mm)' : '纸宽 W (mm)';
    hLabel.textContent = isMi ? '纸高 H（= 边长）' : '纸高 H (mm)';
    widthInput.value = String(art.paper.widthMm);
    heightInput.value = String(art.paper.heightMm);
    widthInput.disabled = isMi;
    heightInput.disabled = isMi;
    wHint.textContent = isMi ? '米字折需要正方形纸，宽高已同步。' : '';
    const pkt = foldedPacketSize(art.paper, art.fold);
    packetInfo.textContent = `折叠后纸包约 ${pkt.w.toFixed(0)} × ${pkt.h.toFixed(0)} mm，共 ${pkt.layers} 层。`;
    for (const btn of sizePanel.querySelectorAll<HTMLButtonElement>('.size-preset')) {
      const w = Number(btn.dataset.w);
      const h = Number(btn.dataset.h);
      btn.classList.toggle('btn-primary', art.paper.widthMm === w && art.paper.heightMm === h);
    }
  }

  const unsub = store.subscribe(refresh);
  refresh();
  return () => unsub();
}
