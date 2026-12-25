import * as duckdb from '@duckdb/duckdb-wasm';
import duckdb_wasm from '@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url';
import mvp_worker from '@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url';
import duckdb_wasm_eh from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url';
import eh_worker from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url';
import type { DuckDBSession } from '../types';

const MANUAL_BUNDLES: duckdb.DuckDBBundles = {
  mvp: {
    mainModule: duckdb_wasm,
    mainWorker: mvp_worker,
  },
  eh: {
    mainModule: duckdb_wasm_eh,
    mainWorker: eh_worker,
  },
};

interface InMemoryRamSingleton {
  activeSessionPromise: Promise<DuckDBSession> | null;
  activeSessionInstance: DuckDBSession | null;
  inMemoryFiles: File[];
  filesByName: Map<string, File>;
}

declare global {
  interface Window {
    __DATA_AGENT_RAM__?: InMemoryRamSingleton;
  }
}

function getRamStore(): InMemoryRamSingleton {
  if (typeof window !== 'undefined') {
    if (!window.__DATA_AGENT_RAM__) {
      window.__DATA_AGENT_RAM__ = {
        activeSessionPromise: null,
        activeSessionInstance: null,
        inMemoryFiles: [],
        filesByName: new Map(),
      };
    }
    return window.__DATA_AGENT_RAM__;
  }
  return {
    activeSessionPromise: null,
    activeSessionInstance: null,
    inMemoryFiles: [],
    filesByName: new Map(),
  };
}

const MAX_PERSISTED_FILE_BYTES = 50 * 1024 * 1024;

export function rememberUploadedFileInMemory(
  file: File,
  handle?: FileSystemFileHandle,
  replaceExisting = false
): void {
  const store = getRamStore();
  if (replaceExisting) {
    store.inMemoryFiles = [file];
    store.filesByName.clear();
    store.filesByName.set(file.name, file);
  } else {
    store.inMemoryFiles = [
      ...store.inMemoryFiles.filter((f) => f.name !== file.name),
      file,
    ];
    store.filesByName.set(file.name, file);
  }
  if (handle) rememberUploadedFileHandle(handle);
  if (file.size <= MAX_PERSISTED_FILE_BYTES) {
    rememberUploadedFileBlob(file, replaceExisting);
  }
}

export function getRememberedFilesInMemory(): File[] {
  return [...getRamStore().inMemoryFiles];
}

export function clearInMemoryFilesOnly(): void {
  const store = getRamStore();
  store.inMemoryFiles = [];
  store.filesByName.clear();
}

export async function getPersistedSessionFileNames(): Promise<string[]> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') return [];
  try {
    const db = await openSessionIdb();
    const names = new Set<string>();
    if (db.objectStoreNames.contains('files')) {
      const tx = db.transaction('files', 'readonly');
      const keys = (await requestResult(tx.objectStore('files').getAllKeys())) as IDBValidKey[];
      await transactionDone(tx);
      for (const k of keys) {
        if (typeof k === 'string' && k) names.add(k);
      }
    }
    if (db.objectStoreNames.contains('handles')) {
      const tx = db.transaction('handles', 'readonly');
      const keys = (await requestResult(tx.objectStore('handles').getAllKeys())) as IDBValidKey[];
      await transactionDone(tx);
      for (const k of keys) {
        if (typeof k === 'string' && k) names.add(k);
      }
    }
    db.close();
    return [...names];
  } catch {
    return [];
  }
}

export function clearRememberedFilesInMemory(): void {
  clearInMemoryFilesOnly();
  if (typeof indexedDB === 'undefined') return;
  try {
    void (async () => {
      const database = await openSessionIdb();
      const storeNames = Array.from(database.objectStoreNames).filter(
        (n) => n === 'handles' || n === 'files'
      );
      if (storeNames.length > 0) {
        const transaction = database.transaction(storeNames, 'readwrite');
        for (const name of storeNames) {
          transaction.objectStore(name).clear();
        }
        await transactionDone(transaction);
      }
      database.close();
    })().catch(() => {});
  } catch { /* IndexedDB is optional */ }
}

export function rememberUploadedFileBlob(file: File, replaceExisting = false): void {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') return;
  try {
    void (async () => {
      const buffer = await file.arrayBuffer();
      const db = await openSessionIdb();
      const storeNames = replaceExisting && db.objectStoreNames.contains('handles')
        ? ['files', 'handles']
        : ['files'];
      const transaction = db.transaction(storeNames, 'readwrite');
      const filesStore = transaction.objectStore('files');
      if (replaceExisting) {
        filesStore.clear();
        if (storeNames.includes('handles')) {
          transaction.objectStore('handles').clear();
        }
      }
      filesStore.put(
        {
          name: file.name,
          type: file.type || 'application/octet-stream',
          lastModified: file.lastModified || Date.now(),
          buffer,
        },
        file.name
      );
      await transactionDone(transaction);
      db.close();
    })().catch(() => {});
  } catch { /* IndexedDB may be unavailable */ }
}

export function rememberUploadedFileHandle(handle: FileSystemFileHandle): void {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') return;
  try {
    void (async () => {
      const db = await openSessionIdb();
      const transaction = db.transaction('handles', 'readwrite');
      transaction.objectStore('handles').put(handle, handle.name);
      await transactionDone(transaction);
      db.close();
    })().catch(() => {});
  } catch { /* IndexedDB or File System Access may be unavailable */ }
}

export async function restoreRememberedFiles(): Promise<File[]> {
  const store = getRamStore();
  if (typeof indexedDB !== 'undefined') {
    try {
      const db = await openSessionIdb();
      if (db.objectStoreNames.contains('files')) {
        const txFiles = db.transaction('files', 'readonly');
        const records = (await requestResult(txFiles.objectStore('files').getAll())) as Array<{
          name: string;
          type: string;
          lastModified?: number;
          buffer: ArrayBuffer;
        }>;
        await transactionDone(txFiles);
        for (const rec of records) {
          if (rec && rec.name && rec.buffer && !store.filesByName.has(rec.name)) {
            const restoredFile = new File([rec.buffer], rec.name, {
              type: rec.type || 'application/octet-stream',
              lastModified: rec.lastModified ?? Date.now(),
            });
            store.filesByName.set(rec.name, restoredFile);
            if (!store.inMemoryFiles.some((f) => f.name === rec.name)) {
              store.inMemoryFiles.push(restoredFile);
            }
          }
        }
      }
      if (db.objectStoreNames.contains('handles')) {
        const transaction = db.transaction('handles', 'readonly');
        const handles = (await requestResult(
          transaction.objectStore('handles').getAll()
        )) as FileSystemFileHandle[];
        await transactionDone(transaction);
        for (const handle of handles) {
          if (store.filesByName.has(handle.name)) continue;
          let permission = await getReadPermission(handle);
          const request = (
            handle as FileSystemFileHandle & {
              requestPermission?: (descriptor: { mode: 'read' }) => Promise<PermissionState>;
            }
          ).requestPermission;
          if (permission === 'prompt' && request) {
            permission = await request.call(handle, { mode: 'read' });
          }
          if (permission === 'granted') {
            const f = await handle.getFile();
            store.filesByName.set(handle.name, f);
            if (!store.inMemoryFiles.some((existing) => existing.name === f.name)) {
              store.inMemoryFiles.push(f);
            }
          }
        }
      }
      db.close();
    } catch { /* return any File objects still resident in this tab */ }
  }
  return [...store.filesByName.values()];
}

function openSessionIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('tabula-local-session', 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('handles')) {
        db.createObjectStore('handles');
      }
      if (!db.objectStoreNames.contains('files')) {
        db.createObjectStore('files');
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => { transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error); transaction.onabort = () => reject(transaction.error); });
}

async function getReadPermission(handle: FileSystemFileHandle): Promise<PermissionState> {
  const withPermission = handle as FileSystemFileHandle & { queryPermission?: (descriptor: { mode: 'read' }) => Promise<PermissionState> };
  return withPermission.queryPermission ? withPermission.queryPermission({ mode: 'read' }) : 'prompt';
}

export function clearSingletonReference(): void {
  const store = getRamStore();
  store.activeSessionPromise = null;
  store.activeSessionInstance = null;
}

async function createDuckDBSession(): Promise<DuckDBSession> {
  const bundle = await duckdb.selectBundle(MANUAL_BUNDLES);
  if (!bundle.mainWorker) {
    throw new Error('Failed to resolve DuckDB-WASM worker bundle.');
  }

  const worker = new Worker(bundle.mainWorker);
  const logger = new duckdb.VoidLogger();
  const db = new duckdb.AsyncDuckDB(logger, worker);

  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);

  // Open strictly in-memory with no persistence
  await db.open({
    path: ':memory:',
  });

  const conn = await db.connect();

  const session: DuckDBSession = {
    db,
    conn,
    worker,
  };

  getRamStore().activeSessionInstance = session;
  return session;
}

export async function initDuckDB(): Promise<DuckDBSession> {
  const store = getRamStore();
  if (store.activeSessionInstance) {
    return store.activeSessionInstance;
  }
  if (!store.activeSessionPromise) {
    store.activeSessionPromise = createDuckDBSession().catch((err) => {
      store.activeSessionPromise = null;
      store.activeSessionInstance = null;
      throw err;
    });
  }
  return store.activeSessionPromise;
}
