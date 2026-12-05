import type { PaperType } from '../types';
import { createArtwork, navigate } from '../state/store';

const PAPERS: { type: PaperType; name: string; desc: string; chip: string }[] = [
  { type: 'redxuan', name: '红宣', desc: '纤维柔韧,透光温润,传统剪纸首选', chip: 'redxuan' },
  { type: 'lazer', name: '蜡光纸', desc: '表面光泽、色彩鲜亮,适合课堂练习', chip: 'lazer' },
];

export function renderPaperPage(root: HTMLElement, draft: {
  paper: PaperType;
  width: number;
  height: number;
}) {
  root.innerHTML = `
    <div class="card">
      <h2>① 选择纸样</h2>
      <div class="grid2">
        ${PAPERS.map((p) => `
          <div class="swatch ${draft.paper === p.type ? 'sel' : ''}" data-paper="${p.type}">
            <div class="chip ${p.chip}"></div>
            <strong>${p.name}</strong>
            <div class="legend" style="margin-top:6px">${p.desc}</div>
          </div>`).join('')}
      </div>
    </div>

    <div class="card">
      <h2>② 设定尺寸(mm)</h2>
      <div class="row">
        <label class="field">宽度
          <input type="number" id="w" min="80" max="600" step="5" value="${draft.width}" />
        </label>
        <label class="field">高度
          <input type="number" id="h" min="80" max="600" step="5" value="${draft.height}" />
        </label>
        <div class="legend">常用:150×150 / 200×200 / 300×300;三折与米字折建议正方形。</div>
      </div>
      <div class="row" style="margin-top:16px">
        <button class="btn" id="next">下一步:选择折法 →</button>
      </div>
    </div>`;

  root.querySelectorAll<HTMLElement>('[data-paper]').forEach((el) =>
    el.addEventListener('click', () => {
      draft.paper = el.dataset.paper as PaperType;
      renderPaperPage(root, draft);
    })
  );
  root.querySelector<HTMLInputElement>('#w')!.addEventListener('input', (e) => {
    draft.width = Number((e.target as HTMLInputElement).value);
  });
  root.querySelector<HTMLInputElement>('#h')!.addEventListener('input', (e) => {
    draft.height = Number((e.target as HTMLInputElement).value);
  });
  root.querySelector('#next')!.addEventListener('click', async () => {
    const w = Math.min(600, Math.max(80, draft.width || 200));
    const h = Math.min(600, Math.max(80, draft.height || 200));
    draft.width = w;
    draft.height = h;
    navigate('fold');
  });
}

export { PAPERS };
