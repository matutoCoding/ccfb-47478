/** 页面五：作品库 —— IndexedDB 作品的浏览、搜索、筛选、复制改版、删除 */
import { h, toast, confirmDialog } from '../ui/dom';
import { store } from '../state';
import { renderThumbnail } from '../render/thumb';
import type { Artwork } from '../core/types';

const thumbCache = new Map<string, string>();

function thumbFor(art: Artwork): string {
  const key = `${art.id}:${art.updatedAt}:${art.paths.length}`;
  const cached = thumbCache.get(key);
  if (cached) return cached;
  try {
    const url = renderThumbnail(art, 340);
    thumbCache.set(key, url);
    return url;
  } catch (e) {
    console.error('缩略图生成失败', e);
    return '';
  }
}

function foldShort(a: Artwork): string {
  const f = a.fold;
  if (f.kind === 'half') return `对折${f.axis === 'h' ? '·横' : '·竖'}`;
  if (f.kind === 'third') return `三折${f.axis === 'h' ? '·横' : '·竖'}`;
  return '米字折';
}

export function mountGallery(root: HTMLElement): () => void {
  let filter: 'all' | 'seed' | 'user' = 'all';
  let query = '';
  const page = h('div', { class: 'page' });
  root.appendChild(page);

  page.appendChild(h('div', { class: 'page-head' },
    h('div', {},
      h('h1', {}, '作品库'),
      h('div', { class: 'desc' }, '20 件内置测试作品覆盖三种折法、两种纸张与各类断连/细桥案例。任意作品可打开刻剪、查看展开检查，或「复制改版」在其基础上创作。'),
    ),
    h('div', { class: 'page-actions' },
      h('button', {
        class: 'btn',
        onClick: async () => {
          const ok = await confirmDialog({ title: '重置为 20 个内置测试作品？', message: '将清空作品库中的全部作品（包括你的自建作品与改版），并恢复初始 20 个种子。此操作不可撤销。', confirmText: '重置', danger: true });
          if (!ok) return;
          await store.resetSeeds();
          thumbCache.clear();
          toast('已恢复 20 个测试作品', 'ok');
          renderGrid();
        },
      }, '↺ 重置测试作品'),
      h('button', {
        class: 'btn btn-primary',
        onClick: async () => { await store.createWork(); location.hash = '#/cut'; },
      }, '＋ 新建作品'),
    ),
  ));

  const toolbar = h('div', { class: 'gallery-toolbar' },
    (() => {
      const input = h('input', { class: 'input', type: 'search', placeholder: '搜索作品名 / 标签…', style: { maxWidth: '280px' } }) as HTMLInputElement;
      input.addEventListener('input', () => { query = input.value.trim().toLowerCase(); renderGrid(); });
      return input;
    })(),
    h('div', { class: 'seg', id: 'filterSeg' },
      h('button', { class: 'seg-btn active', 'data-f': 'all' }, '全部'),
      h('button', { class: 'seg-btn', 'data-f': 'seed' }, '内置 20'),
      h('button', { class: 'seg-btn', 'data-f': 'user' }, '我的'),
    ),
    h('span', { class: 'muted small', id: 'countLabel' }),
  );
  page.appendChild(toolbar);
  toolbar.querySelector('#filterSeg')!.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('.seg-btn') as HTMLButtonElement | null;
    if (!btn) return;
    filter = btn.dataset.f as typeof filter;
    toolbar.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
    renderGrid();
  });

  const grid = h('div', { class: 'gallery-grid' });
  page.appendChild(grid);

  function openArt(art: Artwork, route: string) {
    store.setCurrent(art.id);
    location.hash = route;
  }

  function card(art: Artwork): HTMLElement {
    const img = h('img', { alt: art.name, loading: 'lazy' }) as HTMLImageElement;
    const url = thumbFor(art);
    if (url) img.src = url;
    else img.alt = '缩略图未生成';
    const thumb = h('div', { class: 'thumb-wrap', onClick: () => openArt(art, '#/cut') },
      img,
      h('span', { class: `thumb-badge ${art.origin === 'seed' ? 'seed' : ''}` }, art.origin === 'seed' ? '内置测试' : '我的作品'),
    );
    const name = h('h3', { onClick: () => openArt(art, '#/cut'), title: '打开刻剪' }, art.name);
    const meta = h('div', { class: 'work-meta' },
      h('span', { class: 'tag' }, art.paper.kind === 'wax-red' ? '蜡光纸' : '红宣'),
      h('span', { class: 'tag' }, foldShort(art)),
      h('span', { class: 'tag' }, `${art.paths.length} 刀路`),
    );
    const tags = h('div', { class: 'work-meta' }, (art.tags ?? []).slice(0, 4).map((t) => h('span', { class: 'tag red' }, t)));
    const actions = h('div', { class: 'work-actions' },
      h('button', { class: 'btn btn-sm btn-primary', onClick: () => openArt(art, '#/cut') }, '刻剪'),
      h('button', { class: 'btn btn-sm', onClick: () => openArt(art, '#/preview') }, '预览检查'),
      h('button', {
        class: 'btn btn-sm', title: '复制一份并改名改版',
        onClick: async () => {
          const copy = await store.duplicateWork(art.id);
          if (copy) { toast(`已复制为「${copy.name}」，可直接改版`, 'ok'); location.hash = '#/cut'; }
        },
      }, '复制改版'),
      h('button', {
        class: 'btn btn-sm btn-danger', title: '删除作品',
        onClick: async () => {
          const ok = await confirmDialog({ title: `删除「${art.name}」？`, message: '该作品将从 IndexedDB 中永久删除，此操作不可撤销。', confirmText: '删除', danger: true });
          if (!ok) return;
          await store.removeWork(art.id);
          thumbCache.delete(`${art.id}:${art.updatedAt}:${art.paths.length}`);
          toast('已删除', 'info');
          renderGrid();
        },
      }, '删除'),
    );
    return h('article', { class: 'work-card' }, thumb, h('div', { class: 'work-body' }, name, meta, tags, actions));
  }

  function renderGrid() {
    const works = store.works.filter((w) => {
      if (filter === 'seed' && w.origin !== 'seed') return false;
      if (filter === 'user' && w.origin !== 'user') return false;
      if (query) {
        const hay = `${w.name} ${(w.tags ?? []).join(' ')} ${w.note ?? ''}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
    grid.innerHTML = '';
    (toolbar.querySelector('#countLabel') as HTMLSpanElement).textContent = `共 ${works.length} 件`;
    if (!works.length) {
      grid.appendChild(h('div', { class: 'gallery-empty panel' },
        h('h3', { style: { marginBottom: '8px' } }, '没有符合条件的作品'),
        h('p', { class: 'muted', style: { marginBottom: '16px' } }, '换个关键词或筛选条件，或新建一件作品。'),
        h('button', { class: 'btn btn-primary', onClick: async () => { await store.createWork(); location.hash = '#/cut'; } }, '＋ 新建作品'),
      ));
      return;
    }
    for (const w of works) grid.appendChild(card(w));
  }

  const unsub = store.subscribe(renderGrid);
  renderGrid();
  return () => unsub();
}
