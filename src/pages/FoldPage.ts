import type { FoldType } from '../types';
import { createArtwork, navigate } from '../state/store';
import type { PaperType } from '../types';

const FOLDS: {
  type: FoldType;
  name: string;
  layers: number;
  desc: string;
  svg: string;
}[] = [
  {
    type: 'half',
    name: '对折',
    layers: 2,
    desc: '沿中线一折为二,两层同剪,展开左右对称',
    svg: `<svg viewBox="0 0 120 100">
      <rect x="14" y="14" width="92" height="72" fill="#f6e3e0" stroke="#c0271f" stroke-width="2"/>
      <line x1="60" y1="14" x2="60" y2="86" stroke="#c0271f" stroke-dasharray="5 4" stroke-width="2"/>
      <path d="M60 14 L40 24 M60 30 L40 40 M60 46 L40 56" stroke="#b8862f" fill="none" stroke-width="1.6"/>
      <path d="M30 50 L48 50 l-6 -6 M48 50 l-6 6" stroke="#8f1b15" fill="none" stroke-width="2"/>
    </svg>`,
  },
  {
    type: 'tri',
    name: '三折(六层)',
    layers: 6,
    desc: '以中心分六个 60° 扇形叠合,展开为六面对称团花',
    svg: `<svg viewBox="0 0 120 100">
      <polygon points="60,50 104,24 104,76" fill="#f6e3e0" stroke="#c0271f" stroke-width="2"/>
      <g stroke="#c0271f" stroke-width="1.4" stroke-dasharray="4 3">
        <line x1="60" y1="50" x2="104" y2="24"/><line x1="60" y1="50" x2="104" y2="76"/>
      </g>
      <line x1="60" y1="50" x2="104" y2="50" stroke="#8f1b15" stroke-width="2"/>
      <circle cx="78" cy="50" r="6" fill="none" stroke="#b8862f" stroke-width="1.6"/>
    </svg>`,
  },
  {
    type: 'mi',
    name: '米字折(八层)',
    layers: 8,
    desc: '横竖加两条对角折出米字,八个 45° 扇形叠合',
    svg: `<svg viewBox="0 0 120 100">
      <polygon points="60,50 100,22 108,58" fill="#f6e3e0" stroke="#c0271f" stroke-width="2"/>
      <g stroke="#c0271f" stroke-width="1.3" stroke-dasharray="4 3">
        <line x1="60" y1="50" x2="100" y2="22"/><line x1="60" y1="50" x2="108" y2="58"/>
      </g>
      <line x1="60" y1="50" x2="104" y2="40" stroke="#8f1b15" stroke-width="2"/>
      <circle cx="82" cy="44" r="5" fill="none" stroke="#b8862f" stroke-width="1.6"/>
    </svg>`,
  },
];

export function renderFoldPage(
  root: HTMLElement,
  draft: { paper: PaperType; width: number; height: number; fold: FoldType; axis: 'vertical' | 'horizontal' }
) {
  root.innerHTML = `
    <div class="card">
      <h2>选择折法 · 纸张 ${draft.width}×${draft.height}mm</h2>
      <div class="fold-cards">
        ${FOLDS.map((f) => `
          <div class="fold-card ${draft.fold === f.type ? 'sel' : ''}" data-fold="${f.type}">
            ${f.svg}
            <strong>${f.name}</strong>
            <div class="legend" style="margin:6px 0">${f.desc}</div>
            <span class="tag">${f.layers} 层</span>
          </div>`).join('')}
      </div>
      <div id="axisBox" style="margin-top:14px; ${draft.fold === 'half' ? '' : 'display:none'}">
        <label class="field" style="max-width:220px">对折折痕方向
          <select id="axis">
            <option value="vertical" ${draft.axis === 'vertical' ? 'selected' : ''}>竖直折痕(左右对称)</option>
            <option value="horizontal" ${draft.axis === 'horizontal' ? 'selected' : ''}>水平折痕(上下对称)</option>
          </select>
        </label>
      </div>
      <div class="row" style="margin-top:18px">
        <button class="btn ghost" id="back">← 返回改纸样</button>
        <button class="btn" id="create">进入刻剪工作台 →</button>
      </div>
      <p class="hint" style="margin-top:14px">
        折叠映射由等距反射矩阵保证:刀线画在折叠后的纸层上,展开时对每一层做严格逆变换并与该层多边形求交,
        因此展开图与折叠剪线一一对应,数学上不会错位。
      </p>
    </div>`;

  root.querySelectorAll<HTMLElement>('[data-fold]').forEach((el) =>
    el.addEventListener('click', () => {
      draft.fold = el.dataset.fold as FoldType;
      renderFoldPage(root, draft);
    })
  );
  root.querySelector<HTMLSelectElement>('#axis')?.addEventListener('change', (e) => {
    draft.axis = (e.target as HTMLSelectElement).value as 'vertical' | 'horizontal';
  });
  root.querySelector('#back')!.addEventListener('click', () => navigate('paper'));
  root.querySelector('#create')!.addEventListener('click', async () => {
    const art = await createArtwork(
      { type: draft.paper, width: draft.width, height: draft.height },
      { type: draft.fold, axis: draft.axis, layerOrder: [] }
    );
    navigate('cut');
    return art;
  });
}
