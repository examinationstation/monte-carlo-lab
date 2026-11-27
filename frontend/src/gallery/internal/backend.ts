import type { GalleryItem } from '../types'

/** Where items live between visits. The in-memory backend is the fallback when IndexedDB is missing or fails. */
export interface GalleryBackend {
  kind: 'indexeddb' | 'memory'
  getAll(): Promise<GalleryItem[]>
  put(item: GalleryItem): Promise<void>
  remove(ids: string[]): Promise<void>
}

const DB_NAME = 'omega-gallery'
const STORE = 'items'

const memoryItems = new Map<string, GalleryItem>()

export function memoryBackend(): GalleryBackend {
  return {
    kind: 'memory',
    getAll: async () => Array.from(memoryItems.values()),
    put: async (item) => {
      memoryItems.set(item.id, item)
    },
    remove: async (ids) => {
      for (const id of ids) memoryItems.delete(id)
    },
  }
}

export function resetMemoryBackend(): void {
  memoryItems.clear()
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1)
    open.onupgradeneeded = () => {
      const db = open.result
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' })
        store.createIndex('contentKey', 'contentKey', { unique: false })
      }
    }
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
    open.onblocked = () => reject(new Error('blocked'))
  })
}

/** Opens IndexedDB, or returns the in-memory backend. Never throws. */
export async function openBackend(): Promise<GalleryBackend> {
  try {
    if (typeof indexedDB === 'undefined' || !indexedDB) return memoryBackend()
    const db = await openDb()
    return {
      kind: 'indexeddb',
      getAll: async () => req(db.transaction(STORE, 'readonly').objectStore(STORE).getAll() as IDBRequest<GalleryItem[]>),
      put: async (item) => {
        const tx = db.transaction(STORE, 'readwrite')
        tx.objectStore(STORE).put(item)
        await done(tx)
      },
      remove: async (ids) => {
        if (ids.length === 0) return
        const tx = db.transaction(STORE, 'readwrite')
        for (const id of ids) tx.objectStore(STORE).delete(id)
        await done(tx)
      },
    }
  } catch {
    return memoryBackend()
  }
}
