/**
 * IndexedDB 持久化层：作品库 + 元信息（种子版本、设置）。
 * 纯 Promise 封装，无第三方依赖。
 */
import type { Artwork } from './core/types';
import { SEED_WORKS } from './core/seeds';

const DB_NAME = 'zhijian-papercut-studio';
const DB_VERSION = 1;
const STORE_WORKS = 'works';
const STORE_META = 'meta';
const SEED_VERSION = '1';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_WORKS)) {
        const store = db.createObjectStore(STORE_WORKS, { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt');
        store.createIndex('origin', 'origin');
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = run(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export async function getAllWorks(): Promise<Artwork[]> {
  const works = await tx<Artwork[]>(STORE_WORKS, 'readonly', (s) => s.getAll() as IDBRequest<Artwork[]>);
  works.sort((a, b) => b.updatedAt - a.updatedAt);
  return works;
}

export async function getWork(id: string): Promise<Artwork | undefined> {
  return tx<Artwork | undefined>(STORE_WORKS, 'readonly', (s) => s.get(id) as IDBRequest<Artwork | undefined>);
}

export async function putWork(art: Artwork): Promise<void> {
  await tx(STORE_WORKS, 'readwrite', (s) => s.put(art));
}

export async function deleteWork(id: string): Promise<void> {
  await tx(STORE_WORKS, 'readwrite', (s) => s.delete(id));
}

async function getMeta(key: string): Promise<string | undefined> {
  const row = await tx<{ key: string; value: string } | undefined>(STORE_META, 'readonly', (s) =>
    s.get(key) as IDBRequest<{ key: string; value: string } | undefined>,
  );
  return row?.value;
}

async function setMeta(key: string, value: string): Promise<void> {
  await tx(STORE_META, 'readwrite', (s) => s.put({ key, value }));
}

/**
 * 首次启动播种 20 个测试作品。
 * 用 meta 中的 seedVersion 保证只播一次；若作品库为空（例如用户清空过），
 * 也会补齐种子，便于演示与自检。
 */
export async function ensureSeeded(): Promise<{ seeded: boolean; count: number }> {
  const version = await getMeta('seedVersion');
  const existing = await getAllWorks();
  const hasSeeds = existing.some((w) => w.origin === 'seed');
  if (version === SEED_VERSION && hasSeeds) return { seeded: false, count: existing.length };
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction([STORE_WORKS, STORE_META], 'readwrite');
    const ws = t.objectStore(STORE_WORKS);
    // 仅在缺少同 id 种子时写入，保留用户对种子的改版（复制改版走新 id）
    for (const seed of SEED_WORKS) {
      const req = ws.get(seed.id);
      req.onsuccess = () => {
        if (!req.result) ws.put(seed);
      };
    }
    t.objectStore(STORE_META).put({ key: 'seedVersion', value: SEED_VERSION });
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
  const all = await getAllWorks();
  return { seeded: true, count: all.length };
}

/** 重置为初始 20 个种子（教学页/库页可用） */
export async function resetToSeeds(): Promise<Artwork[]> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction([STORE_WORKS, STORE_META], 'readwrite');
    t.objectStore(STORE_WORKS).clear();
    const ws = t.objectStore(STORE_WORKS);
    for (const seed of SEED_WORKS) ws.put(seed);
    t.objectStore(STORE_META).put({ key: 'seedVersion', value: SEED_VERSION });
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
  return getAllWorks();
}
