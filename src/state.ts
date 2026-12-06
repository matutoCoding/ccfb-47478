/**
 * 轻量全局状态：作品列表、当前编辑作品、检查/预览设置。
 * 变更后防抖写入 IndexedDB；UI 通过 subscribe 重渲染。
 */
import { ensureSeeded, getAllWorks, putWork, deleteWork, resetToSeeds } from './db';
import type { Artwork, FoldSpec, PaperSpec } from './core/types';
import { uid } from './core/fold';

export interface AppSettings {
  thinWidthMm: number;
  dangerWidthMm: number;
  /** 展开预览：贴窗逆光模式 */
  backlight: boolean;
  /** 展开预览：检查叠加（碎片/细桥/孔） */
  showOverlay: boolean;
  /** 展开预览：显示折痕 */
  showCreases: boolean;
}

const DEFAULT_SETTINGS: AppSettings = {
  thinWidthMm: 2.0,
  dangerWidthMm: 0.9,
  backlight: false,
  showOverlay: true,
  showCreases: true,
};

const SETTINGS_KEY = 'zhijian-settings-v1';
const CURRENT_KEY = 'zhijian-current-v1';

type Listener = () => void;

class Store {
  works: Artwork[] = [];
  currentId: string | null = null;
  ready = false;
  settings: AppSettings = { ...DEFAULT_SETTINGS };
  /** 每次作品内容/列表变化自增，驱动画布重绘 */
  revision = 0;
  saveState: 'idle' | 'saving' | 'saved' = 'idle';
  private listeners = new Set<Listener>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit() {
    this.revision++;
    for (const fn of this.listeners) fn();
  }

  async init(): Promise<void> {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) this.settings = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch { /* 忽略损坏的设置 */ }
    await ensureSeeded();
    this.works = await getAllWorks();
    const savedCurrent = localStorage.getItem(CURRENT_KEY);
    this.currentId =
      (savedCurrent && this.works.some((w) => w.id === savedCurrent) ? savedCurrent : null) ??
      this.works.find((w) => w.id === 'seed-07')?.id ??
      this.works[0]?.id ??
      null;
    this.ready = true;
    this.emit();
  }

  current(): Artwork | undefined {
    return this.works.find((w) => w.id === this.currentId);
  }

  setCurrent(id: string | null) {
    this.currentId = id;
    if (id) localStorage.setItem(CURRENT_KEY, id);
    this.emit();
  }

  updateSettings(patch: Partial<AppSettings>) {
    this.settings = { ...this.settings, ...patch };
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
    } catch { /* ignore */ }
    this.emit();
  }

  /** 修改当前作品并防抖持久化 */
  mutateCurrent(mut: (art: Artwork) => void, opts: { immediate?: boolean } = {}) {
    const art = this.current();
    if (!art) return;
    mut(art);
    art.updatedAt = Date.now();
    this.emit();
    this.scheduleSave(art, opts.immediate ? 0 : 350);
  }

  /** 立即保存当前作品（切换页面/手动保存时） */
  async flushCurrent(): Promise<void> {
    const art = this.current();
    if (!art) return;
    const t = this.timers.get(art.id);
    if (t) clearTimeout(t);
    this.timers.delete(art.id);
    await putWork(art);
    this.saveState = 'saved';
    this.emit();
  }

  private scheduleSave(art: Artwork, delay: number) {
    const old = this.timers.get(art.id);
    if (old) clearTimeout(old);
    this.saveState = 'saving';
    const t = setTimeout(async () => {
      this.timers.delete(art.id);
      try {
        await putWork(art);
        this.saveState = 'saved';
        this.emit();
      } catch (e) {
        console.error('保存失败', e);
        this.saveState = 'idle';
      }
    }, delay);
    this.timers.set(art.id, t);
  }

  async createWork(name?: string, paper?: PaperSpec, fold?: FoldSpec): Promise<Artwork> {
    const now = Date.now();
    const art: Artwork = {
      id: uid('w'),
      name: name ?? `我的剪纸 ${this.works.filter((w) => w.origin === 'user').length + 1}`,
      paper: paper ? { ...paper } : { kind: 'xuan-red', widthMm: 200, heightMm: 200 },
      fold: fold ? { ...fold } : { kind: 'half', axis: 'v' },
      paths: [],
      createdAt: now,
      updatedAt: now,
      origin: 'user',
      tags: ['我的作品'],
    };
    await putWork(art);
    this.works = await getAllWorks();
    this.setCurrent(art.id);
    return art;
  }

  async duplicateWork(id: string): Promise<Artwork | undefined> {
    const src = this.works.find((w) => w.id === id);
    if (!src) return;
    const now = Date.now();
    const copy: Artwork = JSON.parse(JSON.stringify(src)) as Artwork;
    copy.id = uid('w');
    copy.name = `${src.name}·改版`;
    copy.origin = 'user';
    copy.tags = Array.from(new Set([...(src.tags ?? []), '改版']));
    copy.createdAt = now;
    copy.updatedAt = now;
    delete copy.expect;
    await putWork(copy);
    this.works = await getAllWorks();
    this.setCurrent(copy.id);
    return copy;
  }

  async removeWork(id: string): Promise<void> {
    await deleteWork(id);
    this.works = await getAllWorks();
    if (this.currentId === id) {
      this.currentId = this.works[0]?.id ?? null;
      if (this.currentId) localStorage.setItem(CURRENT_KEY, this.currentId);
    }
    this.emit();
  }

  async resetSeeds(): Promise<void> {
    this.works = await resetToSeeds();
    if (!this.works.some((w) => w.id === this.currentId)) this.setCurrent(this.works[0]?.id ?? null);
    else this.emit();
  }
}

export const store = new Store();
