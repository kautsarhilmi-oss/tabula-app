import React, { useCallback } from 'react';
import { useSession } from '../SessionProvider';

export function DeleteSessionButton(): React.ReactElement | null {
  const { tables, messages, traces, deleteSession } = useSession();

  const hasData = tables.length > 0 || messages.length > 0 || traces.length > 0;

  const handleDelete = useCallback(async (): Promise<void> => {
    await deleteSession();
  }, [deleteSession]);

  if (!hasData) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={() => {
        void handleDelete();
      }}
      title="Bersihkan lembar kerja dan mulai baru"
      style={{
        padding: '5px 10px',
        borderRadius: '6px',
        border: '1px solid var(--border-strong)',
        backgroundColor: 'var(--bg-card)',
        color: 'var(--text-secondary)',
        fontSize: '12px',
        fontWeight: 500,
        cursor: 'pointer',
      }}
    >
      Reset
    </button>
  );
}
