import { getState, openArtwork, duplicateArtwork, removeArtwork, navigate, renameArtwork } from '../state/store';
import { drawThumb } from '../render/thumb';
import { analyzeArtwork } from '../core/analysis';

export function renderGalleryPage(root: HTMLElement) {
  const arts = getState().artworks;
  root.innerHTML = `
    <div class="card">
      <h2>作品库(共 ${arts.length} 件)</h2>
      <div class="row">
        <button class="btn" id="newArt">＋ 新建作品</button>
        <div class="legend">教学样稿与你的作品都保存在浏览器 IndexedDB 中,刷新不丢失;每件均可复制改版。</div>
      </div>
    </div>
    ${arts.length === 0 ? '<div class="empty">还没有作品,点击「新建作品」开始。</div>' : ''}
    <div class="gallery">
      ${arts
        .map(
          (a) => `
        <div class="art-card" data-id="${a.id}">
          <div class="thumb"><canvas></canvas></div>
          <div class="meta">
            <input class="name-input" data-id="${a.id}" value="${a.name.replace(/"/g, '&quot;')}" style="border:0;background:transparent;font-weight:700;font-size:14px;color:inherit;padding:0" />
            <div class="sub">
              ${a.paper.type === 'redxuan' ? '红宣' : '蜡光纸'} · ${a.paper.width}×${a.paper.height}mm ·
              ${a.fold.type === 'half' ? '对折' : a.fold.type === 'tri' ? '三折' : '米字折'} ·
              ${a.cuts.length} 笔
            </div>
            <div class="sub check" data-id="${a.id}"></div>
            <div class="actions">
              <button class="btn" data-act="open">打开</button>
              <button class="btn ghost" data-act="copy">复制改版</button>
              <button class="btn ghost" data-act="del">删除</button>
            </div>
          </div>
        </div>`
        )
        .join('')}
    </div>`;

  root.querySelector('#newArt')?.addEventListener('click', () => navigate('paper'));

  root.querySelectorAll<HTMLElement>('.art-card').forEach((card) => {
    const id = card.dataset.id!;
    const art = arts.find((a) => a.id === id)!;
    drawThumb(card.querySelector('canvas')!, art);

    // 检查摘要
    const res = analyzeArtwork(art, { cellMm: 0.8, minBridgeMm: 2 });
    const err = res.issues.filter((i) => i.severity === 'error').length;
    const warn = res.issues.filter((i) => i.severity === 'warning').length;
    const box = card.querySelector<HTMLElement>('.check')!;
    box.innerHTML = err
      ? `<span class="badge error">${err} 处断裂风险</span>`
      : warn
        ? `<span class="badge warning">${warn} 处细颈</span>`
        : `<span class="badge info">检查通过</span>`;

    card.querySelectorAll<HTMLElement>('[data-act]').forEach((btn) =>
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const act = btn.dataset.act;
        if (act === 'open') {
          openArtwork(id);
          navigate('cut');
        } else if (act === 'copy') {
          await duplicateArtwork(id);
        } else if (act === 'del') {
          if (confirm(`确定删除「${art.name}」?此操作不可恢复。`)) await removeArtwork(id);
        }
      })
    );
  });

  root.querySelectorAll<HTMLInputElement>('.name-input').forEach((inp) =>
    inp.addEventListener('change', () => renameArtwork(inp.dataset.id!, inp.value))
  );
}
