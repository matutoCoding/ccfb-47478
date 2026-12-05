// 轻量响应式 store(无框架):当前作品、作品库、路由,订阅者手动重渲染。

import type { Artwork, PaperSpec, FoldConfig, CutEntity } from '../types';
import * as db from '../data/db';
import { generateSeedArtworks } from '../data/seeds';

export type Page = 'paper' | 'fold' | 'cut' | 'preview' | 'gallery' | 'teach';

interface State {
  page: Page;
  artworks: Artwork[];
  currentId: string | null;
  loaded: boolean;
}

type Listener = () => void;

const listeners = new Set<Listener>();
let state: State = { page: 'gallery', artworks: [], currentId: null, loaded: false };

export function getState(): State {
  return state;
}

export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit() {
  for (const fn of listeners) fn();
}

export function navigate(page: Page) {
  state = { ...state, page };
  emit();
}

export function currentArtwork(): Artwork | null {
  return state.artworks.find((a) => a.id === state.currentId) ?? null;
}

async function persist(art: Artwork) {
  art.updatedAt = Date.now();
  await db.putArtwork(art);
  state = {
    ...state,
    artworks: [art, ...state.artworks.filter((a) => a.id !== art.id)].sort(
      (a, b) => b.updatedAt - a.updatedAt
    ),
  };
  emit();
}

/** 首次进入:载入库,若为空则灌入 20 个教学样稿 */
export async function bootstrap(): Promise<void> {
  if (state.loaded) return;
  let rows = await db.getAllArtworks();
  if (rows.length === 0) {
    const seeds = generateSeedArtworks();
    await db.bulkPut(seeds);
    rows = seeds;
  }
  state = { ...state, artworks: rows, loaded: true };
  emit();
}

export async function createArtwork(paper: PaperSpec, fold: FoldConfig): Promise<Artwork> {
  const art: Artwork = {
    id: db.newId(),
    name: `未命名作品 ${state.artworks.length + 1}`,
    paper,
    fold,
    cuts: [],
    bladeWidth: 1.5,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  await db.putArtwork(art);
  state = {
    ...state,
    artworks: [art, ...state.artworks].sort((a, b) => b.updatedAt - a.updatedAt),
    currentId: art.id,
  };
  emit();
  return art;
}

export function openArtwork(id: string) {
  state = { ...state, currentId: id };
  emit();
}

export async function duplicateArtwork(id: string): Promise<Artwork | null> {
  const src = state.artworks.find((a) => a.id === id);
  if (!src) return null;
  const copy: Artwork = structuredClone(src);
  copy.id = db.newId();
  copy.name = `${src.name} · 改版`;
  copy.createdAt = Date.now();
  copy.updatedAt = Date.now();
  copy.seed = false;
  copy.flaw = null;
  await db.putArtwork(copy);
  state = {
    ...state,
    artworks: [copy, ...state.artworks].sort((a, b) => b.updatedAt - a.updatedAt),
    currentId: copy.id,
  };
  emit();
  return copy;
}

export async function removeArtwork(id: string) {
  await db.deleteArtwork(id);
  state = {
    ...state,
    artworks: state.artworks.filter((a) => a.id !== id),
    currentId: state.currentId === id ? null : state.currentId,
  };
  emit();
}

export async function renameArtwork(id: string, name: string) {
  const art = state.artworks.find((a) => a.id === id);
  if (!art) return;
  art.name = name.trim() || art.name;
  await persist(art);
}

export async function updatePaper(id: string, paper: PaperSpec) {
  const art = state.artworks.find((a) => a.id === id);
  if (!art) return;
  art.paper = paper;
  await persist(art);
}

export async function updateFold(id: string, fold: FoldConfig) {
  const art = state.artworks.find((a) => a.id === id);
  if (!art) return;
  art.fold = fold;
  art.cuts = []; // 换折法后旧 packet 刀线不再适用,清空以免错位
  await persist(art);
}

export async function updateCuts(id: string, cuts: CutEntity[], bladeWidth?: number) {
  const art = state.artworks.find((a) => a.id === id);
  if (!art) return;
  art.cuts = cuts;
  if (bladeWidth !== undefined) art.bladeWidth = bladeWidth;
  await persist(art);
}

export function newCutId(): string {
  return db.newId().slice(0, 8) + '-' + Math.floor(Date.now() % 1e6).toString(36);
}
