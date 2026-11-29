import type {
  GuideVisibility,
  KdpSpecConfig,
  ValidationReport,
  WorkspaceTab,
} from '../types/kdp';

const DB_NAME = 'kdp-pdf-studio-db';
const DB_VERSION = 1;
const STORE_NAME = 'sessions';
const ACTIVE_KEY = 'active-session';

export interface PersistedSessionPayload {
  version: 1;
  savedAt: string;
  activeTab: WorkspaceTab;
  currentPage: number;
  config: KdpSpecConfig;
  guides: GuideVisibility;
  fileName: string | null;
  pdfBuffer: ArrayBuffer | null;
  originalBuffer: ArrayBuffer | null;
  historyBuffers: ArrayBuffer[];
  report: ValidationReport | null;
}

export interface SessionSaveInput {
  activeTab: WorkspaceTab;
  currentPage: number;
  config: KdpSpecConfig;
  guides: GuideVisibility;
  fileName: string | null;
  pdfBytes: Uint8Array | null;
  originalBytes: Uint8Array | null;
  history: Uint8Array[];
  report: ValidationReport | null;
}

export interface SessionSaveResult {
  ok: boolean;
  savedAt?: string;
  trimmedHistory?: boolean;
  errorType?: 'quota' | 'unavailable' | 'error';
  message?: string;
}

export interface SessionLoadResult {
  ok: boolean;
  session: {
    savedAt: string;
    activeTab: WorkspaceTab;
    currentPage: number;
    config: KdpSpecConfig;
    guides: GuideVisibility;
    fileName: string | null;
    pdfBytes: Uint8Array | null;
    originalBytes: Uint8Array | null;
    history: Uint8Array[];
    report: ValidationReport | null;
  } | null;
  errorMessage?: string;
}

function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDbAvailable()) {
      reject(new Error('IndexedDB is unavailable in this browser context.'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB.'));
    request.onblocked = () => reject(new Error('IndexedDB open request was blocked.'));
  });
}

function writeRecord(db: IDBDatabase, payload: PersistedSessionPayload): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(payload, ACTIVE_KEY);

    req.onerror = () => reject(req.error ?? new Error('Failed to write session record.'));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed.'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
  });
}

function readRecord(db: IDBDatabase): Promise<PersistedSessionPayload | null> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(ACTIVE_KEY);

    req.onsuccess = () => {
      resolve((req.result as PersistedSessionPayload | undefined) ?? null);
    };
    req.onerror = () => reject(req.error ?? new Error('Failed to read session record.'));
  });
}

function deleteRecord(db: IDBDatabase): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(ACTIVE_KEY);

    req.onerror = () => reject(req.error ?? new Error('Failed to delete session record.'));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB delete transaction failed.'));
  });
}

function toSafeArrayBuffer(bytes: Uint8Array | null): ArrayBuffer | null {
  if (!bytes) return null;
  return bytes.slice().buffer;
}

function isQuotaError(err: unknown): boolean {
  if (!err) return false;
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    msg.includes('quota')
  );
}

// Serialize IndexedDB saves sequentially to prevent transaction races
let saveQueue: Promise<unknown> = Promise.resolve();

export function saveSessionToIndexedDb(input: SessionSaveInput): Promise<SessionSaveResult> {
  const run = async (): Promise<SessionSaveResult> => {
    if (!isIndexedDbAvailable()) {
      return {
        ok: false,
        errorType: 'unavailable',
        message: 'IndexedDB is unavailable. Session changes remain active in memory only.',
      };
    }

    let db: IDBDatabase | null = null;
    try {
      db = await openDatabase();
      const savedAt = new Date().toISOString();

      // Cap undo snapshots stored to avoid excessive disk usage while preserving recent steps
      const cappedHistory = input.history.slice(-6);

      const fullPayload: PersistedSessionPayload = {
        version: 1,
        savedAt,
        activeTab: input.activeTab,
        currentPage: input.currentPage,
        config: input.config,
        guides: input.guides,
        fileName: input.fileName,
        pdfBuffer: toSafeArrayBuffer(input.pdfBytes),
        originalBuffer: toSafeArrayBuffer(input.originalBytes),
        historyBuffers: cappedHistory.map((b) => b.slice().buffer),
        report: input.report,
      };

      try {
        await writeRecord(db, fullPayload);
        return { ok: true, savedAt, trimmedHistory: false };
      } catch (err) {
        if (!isQuotaError(err)) {
          throw err;
        }

        // Fallback 1: Save active PDF + original + report without undo history
        const reducedPayload: PersistedSessionPayload = {
          ...fullPayload,
          historyBuffers: [],
        };
        try {
          await writeRecord(db, reducedPayload);
          return {
            ok: true,
            savedAt,
            trimmedHistory: true,
            message: 'Browser storage space is tight; saved document without undo history.',
          };
        } catch (err2) {
          if (!isQuotaError(err2)) {
            throw err2;
          }

          // Fallback 2: Save active edited PDF + settings + report without duplicate original buffer
          const minimalPayload: PersistedSessionPayload = {
            ...reducedPayload,
            originalBuffer: null,
          };
          try {
            await writeRecord(db, minimalPayload);
            return {
              ok: true,
              savedAt,
              trimmedHistory: true,
              message: 'Browser storage space is tight; saved active PDF and report without reset backup.',
            };
          } catch {
            return {
              ok: false,
              errorType: 'quota',
              message:
                'Browser storage quota exceeded. Your current PDF and edits remain safe in memory—export your PDF before closing.',
            };
          }
        }
      }
    } catch (err) {
      return {
        ok: false,
        errorType: isQuotaError(err) ? 'quota' : 'error',
        message:
          err instanceof Error
            ? `Unable to save session locally (${err.message}). Your current PDF remains in memory.`
            : 'Unable to save session locally. Your current PDF remains in memory.',
      };
    } finally {
      db?.close();
    }
  };

  const next = saveQueue.then(run, run);
  saveQueue = next.catch(() => undefined);
  return next;
}

export async function loadSessionFromIndexedDb(): Promise<SessionLoadResult> {
  if (!isIndexedDbAvailable()) {
    return { ok: false, session: null };
  }

  let db: IDBDatabase | null = null;
  try {
    db = await openDatabase();
    const record = await readRecord(db);
    if (!record || record.version !== 1) {
      return { ok: true, session: null };
    }

    const pdfBytes = record.pdfBuffer ? new Uint8Array(record.pdfBuffer) : null;
    const originalBytes = record.originalBuffer
      ? new Uint8Array(record.originalBuffer)
      : pdfBytes
        ? pdfBytes.slice()
        : null;

    return {
      ok: true,
      session: {
        savedAt: record.savedAt,
        activeTab: record.activeTab ?? 'preflight',
        currentPage: record.currentPage ?? 1,
        config: record.config,
        guides: record.guides,
        fileName: record.fileName,
        pdfBytes,
        originalBytes,
        history: Array.isArray(record.historyBuffers)
          ? record.historyBuffers.map((buf) => new Uint8Array(buf))
          : [],
        report: record.report ?? null,
      },
    };
  } catch (err) {
    return {
      ok: false,
      session: null,
      errorMessage:
        err instanceof Error ? `Could not restore saved session: ${err.message}` : undefined,
    };
  } finally {
    db?.close();
  }
}

export async function clearSessionFromIndexedDb(): Promise<{ ok: boolean; errorMessage?: string }> {
  if (!isIndexedDbAvailable()) {
    return { ok: true };
  }

  // Wait for any in-flight save before clearing
  await saveQueue.catch(() => undefined);

  let db: IDBDatabase | null = null;
  try {
    db = await openDatabase();
    await deleteRecord(db);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      errorMessage: err instanceof Error ? err.message : 'Failed to clear IndexedDB session.',
    };
  } finally {
    db?.close();
  }
}
