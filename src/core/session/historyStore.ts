import type { ChatMessage, UploadMetadata } from '../types';

export interface SavedChatSessionSummary {
  id: string;
  title: string;
  customTitle?: boolean;
  createdAt: string;
  updatedAt: string;
  fileNames: string[];
  messageCount: number;
  previewText: string;
}

export interface SavedChatSessionRecord extends SavedChatSessionSummary {
  messages: ChatMessage[];
  notes: string;
  uploadMetadata: UploadMetadata | null;
}

interface StoredFilePayload {
  name: string;
  type: string;
  lastModified: number;
  buffer: ArrayBuffer;
}

interface StoredSessionFilesRecord {
  sessionId: string;
  files: StoredFilePayload[];
}

const HISTORY_DB_NAME = 'tabula_chat_history_v1';
const HISTORY_DB_VERSION = 1;
const SESSIONS_STORE = 'sessions';
const FILES_STORE = 'session_files';
const MAX_SAVED_SESSIONS = 30;
const MAX_TOTAL_SESSION_FILE_BYTES = 50 * 1024 * 1024;

export function createNewSessionId(): string {
  return `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function deriveSessionTitle(params: {
  messages: ChatMessage[];
  uploadMetadata: UploadMetadata | null;
  fileNames: string[];
  fallback?: string;
}): string {
  const firstUser = params.messages.find((m) => m.role === 'user' && m.content.trim().length > 0);
  if (firstUser) {
    const clean = firstUser.content.replace(/\s+/g, ' ').trim();
    return clean.length > 52 ? `${clean.slice(0, 49)}...` : clean;
  }
  const primaryFile = params.uploadMetadata?.fileName || params.fileNames[0];
  if (primaryFile) {
    return primaryFile.length > 48 ? `${primaryFile.slice(0, 45)}...` : primaryFile;
  }
  return params.fallback || 'Analisis Tanpa Judul';
}

function buildPreviewText(messages: ChatMessage[], fileNames: string[]): string {
  const lastMeaningful = [...messages]
    .reverse()
    .find((m) => !m.isStreaming && m.content.trim().length > 0);
  if (lastMeaningful) {
    const plain = lastMeaningful.content
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/[#*_`>|]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (plain.length > 0) {
      return plain.length > 78 ? `${plain.slice(0, 75)}...` : plain;
    }
  }
  if (fileNames.length > 0) {
    return fileNames.join(', ');
  }
  return '';
}

function openHistoryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(HISTORY_DB_NAME, HISTORY_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SESSIONS_STORE)) {
        db.createObjectStore(SESSIONS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(FILES_STORE)) {
        db.createObjectStore(FILES_STORE, { keyPath: 'sessionId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open history DB'));
  });
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IDB request failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IDB transaction aborted'));
  });
}

export async function listSavedChatSessions(): Promise<SavedChatSessionSummary[]> {
  try {
    const db = await openHistoryDb();
    const tx = db.transaction(SESSIONS_STORE, 'readonly');
    const all = (await reqToPromise(tx.objectStore(SESSIONS_STORE).getAll())) as SavedChatSessionRecord[];
    await txDone(tx);
    db.close();
    return all
      .filter((r) => r && typeof r.id === 'string')
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
      .map((r) => ({
        id: r.id,
        title: r.title,
        customTitle: r.customTitle,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        fileNames: Array.isArray(r.fileNames) ? r.fileNames : [],
        messageCount: typeof r.messageCount === 'number' ? r.messageCount : (r.messages?.length ?? 0),
        previewText: r.previewText || buildPreviewText(r.messages ?? [], r.fileNames ?? []),
      }));
  } catch {
    return [];
  }
}

export async function upsertSavedChatSession(params: {
  id: string;
  messages: ChatMessage[];
  notes: string;
  uploadMetadata: UploadMetadata | null;
  files?: File[];
  preserveCustomTitle?: boolean;
}): Promise<SavedChatSessionSummary | null> {
  const completedMessages = params.messages.filter((m) => !m.isStreaming);
  const filesToPersist = params.files ?? [];
  const fileNames = filesToPersist.length > 0
    ? filesToPersist.map((f) => f.name)
    : params.uploadMetadata?.fileName
      ? [params.uploadMetadata.fileName]
      : [];

  const hasContent =
    completedMessages.length > 0 ||
    params.uploadMetadata !== null ||
    params.notes.trim().length > 0 ||
    filesToPersist.length > 0;
  if (!hasContent) return null;

  try {
    // Prepare file buffers BEFORE opening the IndexedDB transaction (transactions auto-commit on async gaps)
    const storedFiles: StoredFilePayload[] = [];
    let totalBytes = 0;
    for (const file of filesToPersist) {
      if (totalBytes + file.size > MAX_TOTAL_SESSION_FILE_BYTES) continue;
      try {
        const buffer = await file.arrayBuffer();
        storedFiles.push({
          name: file.name,
          type: file.type || 'application/octet-stream',
          lastModified: file.lastModified || Date.now(),
          buffer,
        });
        totalBytes += file.size;
      } catch {
        // skip unreadable file
      }
    }

    const db = await openHistoryDb();
    const readTx = db.transaction(SESSIONS_STORE, 'readonly');
    const existing = (await reqToPromise(
      readTx.objectStore(SESSIONS_STORE).get(params.id)
    )) as SavedChatSessionRecord | undefined;
    await txDone(readTx);

    const now = new Date().toISOString();
    const title =
      existing?.customTitle && existing.title.trim()
        ? existing.title
        : deriveSessionTitle({
            messages: completedMessages,
            uploadMetadata: params.uploadMetadata,
            fileNames,
          });

    const record: SavedChatSessionRecord = {
      id: params.id,
      title,
      customTitle: existing?.customTitle ?? false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      messages: completedMessages,
      notes: params.notes,
      uploadMetadata: params.uploadMetadata,
      fileNames: fileNames.length > 0 ? fileNames : existing?.fileNames ?? [],
      messageCount: completedMessages.length,
      previewText: buildPreviewText(completedMessages, fileNames),
    };

    const writeStores = storedFiles.length > 0 ? [SESSIONS_STORE, FILES_STORE] : [SESSIONS_STORE];
    const writeTx = db.transaction(writeStores, 'readwrite');
    writeTx.objectStore(SESSIONS_STORE).put(record);
    if (storedFiles.length > 0) {
      const filesRecord: StoredSessionFilesRecord = {
        sessionId: params.id,
        files: storedFiles,
      };
      writeTx.objectStore(FILES_STORE).put(filesRecord);
    }
    await txDone(writeTx);

    // Prune oldest sessions beyond MAX_SAVED_SESSIONS
    const pruneReadTx = db.transaction(SESSIONS_STORE, 'readonly');
    const allSessions = (await reqToPromise(
      pruneReadTx.objectStore(SESSIONS_STORE).getAll()
    )) as SavedChatSessionRecord[];
    await txDone(pruneReadTx);

    if (allSessions.length > MAX_SAVED_SESSIONS) {
      const sorted = allSessions.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      const toDelete = sorted.slice(MAX_SAVED_SESSIONS);
      const pruneTx = db.transaction([SESSIONS_STORE, FILES_STORE], 'readwrite');
      for (const old of toDelete) {
        pruneTx.objectStore(SESSIONS_STORE).delete(old.id);
        pruneTx.objectStore(FILES_STORE).delete(old.id);
      }
      await txDone(pruneTx);
    }

    db.close();
    return {
      id: record.id,
      title: record.title,
      customTitle: record.customTitle,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      fileNames: record.fileNames,
      messageCount: record.messageCount,
      previewText: record.previewText,
    };
  } catch {
    return null;
  }
}

export async function loadSavedChatSession(
  id: string
): Promise<{ record: SavedChatSessionRecord; files: File[] } | null> {
  try {
    const db = await openHistoryDb();
    const tx = db.transaction([SESSIONS_STORE, FILES_STORE], 'readonly');
    const record = (await reqToPromise(
      tx.objectStore(SESSIONS_STORE).get(id)
    )) as SavedChatSessionRecord | undefined;
    const filesRec = (await reqToPromise(
      tx.objectStore(FILES_STORE).get(id)
    )) as StoredSessionFilesRecord | undefined;
    await txDone(tx);
    db.close();

    if (!record) return null;
    const files: File[] = [];
    if (filesRec && Array.isArray(filesRec.files)) {
      for (const item of filesRec.files) {
        if (item?.buffer && item?.name) {
          files.push(
            new File([item.buffer], item.name, {
              type: item.type || 'application/octet-stream',
              lastModified: item.lastModified || Date.now(),
            })
          );
        }
      }
    }
    return { record, files };
  } catch {
    return null;
  }
}

export async function renameSavedChatSession(id: string, newTitle: string): Promise<boolean> {
  const cleaned = newTitle.trim();
  if (!cleaned) return false;
  try {
    const db = await openHistoryDb();
    const tx = db.transaction(SESSIONS_STORE, 'readwrite');
    const store = tx.objectStore(SESSIONS_STORE);
    const existing = (await reqToPromise(store.get(id))) as SavedChatSessionRecord | undefined;
    if (!existing) {
      db.close();
      return false;
    }
    store.put({
      ...existing,
      title: cleaned.slice(0, 80),
      customTitle: true,
    });
    await txDone(tx);
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function deleteSavedChatSession(id: string): Promise<void> {
  try {
    const db = await openHistoryDb();
    const tx = db.transaction([SESSIONS_STORE, FILES_STORE], 'readwrite');
    tx.objectStore(SESSIONS_STORE).delete(id);
    tx.objectStore(FILES_STORE).delete(id);
    await txDone(tx);
    db.close();
  } catch {
    // ignore
  }
}
