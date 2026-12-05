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
      };
    }
    return window.__DATA_AGENT_RAM__;
  }
  return {
    activeSessionPromise: null,
    activeSessionInstance: null,
    inMemoryFiles: [],
  };
}

export function rememberUploadedFileInMemory(file: File): void {
  const store = getRamStore();
  store.inMemoryFiles = [
    ...store.inMemoryFiles.filter((f) => f.name !== file.name),
    file,
  ];
}

export function getRememberedFilesInMemory(): File[] {
  return [...getRamStore().inMemoryFiles];
}

export function clearRememberedFilesInMemory(): void {
  getRamStore().inMemoryFiles = [];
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
