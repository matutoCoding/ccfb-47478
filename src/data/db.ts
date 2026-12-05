// IndexedDB 作品存储。无第三方依赖,薄 Promise 封装。

import type { Artwork } from '../types';

const DB_NAME = 'jianzhi-studio';
const DB_VERSION = 1;
const STORE = 'artworks';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllArtworks(): Promise<Artwork[]> {
  const db = await openDB();
  try {
    const rows = await tx<Artwork[]>(db, 'readonly', (s) => s.getAll() as IDBRequest<Artwork[]>);
    return rows.sort((a, b) => b.updatedAt - a.updatedAt);
  } finally {
    db.close();
  }
}

export async function getArtwork(id: string): Promise<Artwork | undefined> {
  const db = await openDB();
  try {
    return (await tx<Artwork | undefined>(db, 'readonly', (s) =>
      s.get(id)
    )) as Artwork | undefined;
  } finally {
    db.close();
  }
}

export async function putArtwork(art: Artwork): Promise<void> {
  const db = await openDB();
  try {
    await tx(db, 'readwrite', (s) => s.put(art));
  } finally {
    db.close();
  }
}

export async function bulkPut(artworks: Artwork[]): Promise<void> {
  const db = await openDB();
  try {
    await new Promise<void>((resolve, reject) => {
      const t = db.transaction(STORE, 'readwrite');
      const store = t.objectStore(STORE);
      for (const a of artworks) store.put(a);
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

export async function deleteArtwork(id: string): Promise<void> {
  const db = await openDB();
  try {
    await tx(db, 'readwrite', (s) => s.delete(id));
  } finally {
    db.close();
  }
}

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `art-${Date.now()}-${Math.floor(Math.random() * 1e9).toString(36)}`;
}
