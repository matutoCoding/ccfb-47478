/**
 * 折剪工坊 · 应用入口
 * 哈希路由：#/paper 纸样 · #/fold 折法 · #/cut 刻剪 · #/preview 展开预览 ·
 *           #/gallery 作品库 · #/learn 教学
 */
import './styles.css';
import { store } from './state';
import { h } from './ui/dom';
import { mountPaper } from './ui/page-paper';
import { mountFold } from './ui/page-fold';
import { mountCut } from './ui/page-cut';
import { mountPreview } from './ui/page-preview';
import { mountGallery } from './ui/page-gallery';
import { mountLearn } from './ui/page-learn';

type MountFn = (root: HTMLElement) => () => void;

const ROUTES: Record<string, MountFn> = {
  '#/paper': mountPaper,
  '#/fold': mountFold,
  '#/cut': mountCut,
  '#/preview': mountPreview,
  '#/gallery': mountGallery,
  '#/learn': mountLearn,
};

let cleanup: (() => void) | null = null;
let currentRoute = '';

function renderRoute() {
  const raw = location.hash || '#/cut';
  const key = ROUTES[raw] ? raw : '#/cut';
  if (raw !== key) history.replaceState(null, '', key);
  if (key === currentRoute && document.getElementById('view')?.children.length) {
    // 同路由触发（如 hash 重复）不重建
  }
  currentRoute = key;
  document.querySelectorAll<HTMLAnchorElement>('.nav-link').forEach((a) => {
    a.classList.toggle('active', a.dataset.route === key);
  });
  cleanup?.();
  cleanup = null;
  const view = document.getElementById('view')!;
  view.innerHTML = '';
  try {
    const fn = ROUTES[key];
    const maybeCleanup = fn(view);
    cleanup = typeof maybeCleanup === 'function' ? maybeCleanup : null;
  } catch (e) {
    console.error('页面挂载失败', e);
    view.appendChild(h('div', { class: 'panel', style: { padding: '40px', textAlign: 'center' } },
      h('h2', { style: { color: 'var(--danger)', marginBottom: '10px' } }, '页面加载出错'),
      h('pre', { style: { textAlign: 'left', whiteSpace: 'pre-wrap', color: 'var(--ink-soft)' } }, String(e)),
    ));
  }
  window.scrollTo({ top: 0 });
}

function bindChrome() {
  const chip = document.getElementById('workChip')!;
  const saveState = document.getElementById('saveState')!;
  const saveText = document.getElementById('saveText')!;
  const update = () => {
    const art = store.current();
    chip.innerHTML = '';
    chip.appendChild(h('span', {
      class: 'tag',
      style: { background: art?.origin === 'seed' ? 'var(--gold)' : 'var(--red)', color: '#fff', border: 'none' },
    }, art ? (art.origin === 'seed' ? '内置' : '我的') : '—'));
    chip.appendChild(h('b', {}, art ? art.name : '未选择作品'));
    saveState.classList.toggle('saving', store.saveState === 'saving');
    saveText.textContent = store.saveState === 'saving' ? '保存中…' : '已保存到 IndexedDB';
  };
  store.subscribe(update);
  update();
}

async function bootstrap() {
  try {
    await store.init();
  } catch (e) {
    console.error('初始化失败', e);
  }
  bindChrome();
  window.addEventListener('hashchange', renderRoute);
  renderRoute();
  // 页面关闭前尽量落盘
  window.addEventListener('beforeunload', () => {
    void store.flushCurrent();
  });
}

void bootstrap();
