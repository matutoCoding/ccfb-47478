import './styles.css';
import { bootstrap, getState, navigate, subscribe, currentArtwork, type Page } from './state/store';
import { renderPaperPage } from './pages/PaperPage';
import { renderFoldPage } from './pages/FoldPage';
import { renderCutPage } from './pages/CutPage';
import { renderPreviewPage } from './pages/PreviewPage';
import { renderGalleryPage } from './pages/GalleryPage';
import { renderTeachPage } from './pages/TeachPage';
import type { FoldType, PaperType } from './types';

const TABS: { page: Page; label: string }[] = [
  { page: 'paper', label: '纸样' },
  { page: 'fold', label: '折法' },
  { page: 'cut', label: '刻剪' },
  { page: 'preview', label: '展开预览' },
  { page: 'gallery', label: '作品库' },
  { page: 'teach', label: '教学' },
];

// 新建作品流程中的草稿(尚未入库)
const draft = {
  paper: 'redxuan' as PaperType,
  width: 200,
  height: 200,
  fold: 'tri' as FoldType,
  axis: 'vertical' as const,
};

let cleanup: (() => void) | null = null;
let lastPage: Page | null = null;

function updateNav() {
  const page = getState().page;
  document.querySelectorAll<HTMLElement>('[data-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === page);
  });
}

function route() {
  const root = document.getElementById('view')!;
  cleanup?.();
  cleanup = null;
  const page = getState().page;
  const art = currentArtwork();

  switch (page) {
    case 'paper':
      renderPaperPage(root, draft);
      break;
    case 'fold':
      renderFoldPage(root, draft);
      break;
    case 'cut':
      if (!art) {
        root.innerHTML = '<div class="empty">请先从「纸样」新建作品,或在「作品库」打开一件。</div>';
      } else {
        cleanup = renderCutPage(root, art) ?? null;
      }
      break;
    case 'preview':
      if (!art) {
        root.innerHTML = '<div class="empty">请先在「作品库」打开一件作品。</div>';
      } else {
        cleanup = renderPreviewPage(root, art) ?? null;
      }
      break;
    case 'teach':
      renderTeachPage(root);
      break;
    case 'gallery':
    default:
      renderGalleryPage(root);
      break;
  }
}

function render() {
  const app = document.getElementById('app')!;
  const page = getState().page;
  const pageChanged = lastPage !== page;
  lastPage = page;

  if (!app.querySelector('#view')) {
    // 首次挂载静态骨架,之后只更新导航高亮与视图,避免重挂 Canvas 丢失草稿
    app.innerHTML = `
      <header class="topbar">
        <div class="brand"><span class="seal">剪</span>剪韵坊 · 折叠刻剪工作台</div>
        <nav class="tabs">
          ${TABS.map((t) => `<button data-tab="${t.page}">${t.label}</button>`).join('')}
        </nav>
      </header>
      <main id="view"></main>`;
    app.querySelectorAll<HTMLElement>('[data-tab]').forEach((btn) =>
      btn.addEventListener('click', () => navigate(btn.dataset.tab as Page))
    );
  }
  updateNav();
  // 刻剪/预览页内自动保存只更新数据、不切换页面 -> 不重挂;其余页面每次刷新
  if (pageChanged || (page !== 'cut' && page !== 'preview')) route();
}

subscribe(render);

bootstrap().then(() => {
  render();
});
