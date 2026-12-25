import { clearQualityAuditCache } from '../profiling/auditQuality';
import { clearProfileCache } from '../profiling/profileTable';
import type { DuckDBSession } from '../types';
import {
  clearInMemoryFilesOnly,
  clearRememberedFilesInMemory,
  clearSingletonReference,
} from './initDuckDB';

export async function closeDuckDB(
  session: DuckDBSession | null,
  options?: { preserveSavedFiles?: boolean }
): Promise<void> {
  clearSingletonReference();
  if (options?.preserveSavedFiles) {
    clearInMemoryFilesOnly();
  } else {
    clearRememberedFilesInMemory();
  }
  clearProfileCache();
  clearQualityAuditCache();

  if (!session) {
    return;
  }

  try {
    await session.conn.close();
  } catch {
    // Ignore errors during connection teardown
  }

  try {
    await session.db.reset();
  } catch {
    // Ignore errors during reset
  }

  try {
    await session.db.terminate();
  } catch {
    session.worker.terminate();
  }
}
