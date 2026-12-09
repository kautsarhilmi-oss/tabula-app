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

export function rememberUploadedFileInMemory(file: File, handle?: FileSystemFileHandle): void {
  const store = getRamStore();
  store.inMemoryFiles = [
    ...store.inMemoryFiles.filter((f) => f.name !== file.name),
    file,
  ];
  store.filesByName.set(file.name, file);
  if (handle) rememberUploadedFileHandle(handle);
}

export function getRememberedFilesInMemory(): File[] {
  return [...getRamStore().inMemoryFiles];
}

export function clearRememberedFilesInMemory(): void {
  const store = getRamStore();
  store.inMemoryFiles = [];
  store.filesByName.clear();
  try {
    const request = indexedDB.open('tabula-local-session', 1);
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction('handles', 'readwrite');
      transaction.objectStore('handles').clear();
      transaction.oncomplete = () => database.close();
    };
  } catch { /* IndexedDB is optional */ }
}

export function rememberUploadedFileHandle(handle: FileSystemFileHandle): void {
  if (typeof window === 'undefined') return;
  try {
    void (async () => {
      const db = await openHandleStore();
      const transaction = db.transaction('handles', 'readwrite');
      transaction.objectStore('handles').put(handle, handle.name);
      await transactionDone(transaction);
      db.close();
    })().catch(() => {});
  } catch { /* IndexedDB or File System Access may be unavailable */ }
}

export async function restoreRememberedFiles(): Promise<File[]> {
  const store = getRamStore();
  try {
    const db = await openHandleStore();
    const transaction = db.transaction('handles', 'readonly');
    const handles = await requestResult(transaction.objectStore('handles').getAll()) as FileSystemFileHandle[];
    await transactionDone(transaction);
    db.close();
    for (const handle of handles) {
      let permission = await getReadPermission(handle);
      const request = (handle as FileSystemFileHandle & { requestPermission?: (descriptor: { mode: 'read' }) => Promise<PermissionState> }).requestPermission;
      if (permission === 'prompt' && request) permission = await request.call(handle, { mode: 'read' });
      if (permission === 'granted') store.filesByName.set(handle.name, await handle.getFile());
    }
  } catch { /* return any File objects still resident in this tab */ }
  return [...store.filesByName.values()];
}

function openHandleStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('tabula-local-session', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('handles');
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
