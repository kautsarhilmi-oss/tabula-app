import React, { useMemo } from 'react';
import { useSession } from '../SessionProvider';

export function SessionInfo(): React.ReactElement | null {
  const {
    uploadMetadata,
    tables,
    tableSchemas,
    removeTable,
    downloadTableCsv,
    downloadTableParquet,
    isStreaming,
  } = useSession();

  const summary = useMemo(() => {
    const totalTables = tables.length;
    const totalRows = tables.reduce((sum, t) => sum + t.rowCount, 0);
    const totalColumns = tableSchemas.reduce(
      (sum, s) => sum + s.columns.length,
      0
    );
    return { totalTables, totalRows, totalColumns };
  }, [tables, tableSchemas]);

  if (!uploadMetadata || summary.totalTables === 0) {
    return null;
  }

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        minWidth: 0,
        maxWidth: '100%',
        fontSize: '12px',
        color: 'var(--text-muted)',
      }}
    >
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '5px',
          minWidth: 0,
          maxWidth: '100%',
          padding: '3px 6px 3px 9px',
          borderRadius: '6px',
          backgroundColor: 'var(--bg-subtle)',
          border: '1px solid var(--border-light)',
          color: 'var(--text-body)',
          fontWeight: 500,
        }}
      >
        <span
          title={uploadMetadata.fileName}
          style={{
            maxWidth: '140px',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {uploadMetadata.fileName}
        </span>
        <button
          type="button"
          disabled={isStreaming}
          onClick={() => {
            void downloadTableCsv();
          }}
          title="Unduh tabel sebagai CSV"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1px 6px',
            height: '18px',
            borderRadius: '4px',
            border: '1px solid var(--border-strong)',
            backgroundColor: 'var(--bg-card)',
            color: 'var(--text-primary)',
            fontSize: '10.5px',
            fontWeight: 500,
            lineHeight: 1,
            flexShrink: 0,
            cursor: isStreaming ? 'not-allowed' : 'pointer',
          }}
        >
          CSV
        </button>
        <button
          type="button"
          disabled={isStreaming}
          onClick={() => {
            void downloadTableParquet();
          }}
          title="Unduh tabel sebagai Apache Parquet (.parquet)"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1px 6px',
            height: '18px',
            borderRadius: '4px',
            border: '1px solid var(--border-strong)',
            backgroundColor: 'var(--bg-card)',
            color: 'var(--text-primary)',
            fontSize: '10.5px',
            fontWeight: 500,
            lineHeight: 1,
            flexShrink: 0,
            cursor: isStreaming ? 'not-allowed' : 'pointer',
          }}
        >
          Parquet
        </button>
        <button
          type="button"
          disabled={isStreaming}
          onClick={() => {
            void removeTable();
          }}
          title="Tutup berkas"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '18px',
            height: '18px',
            borderRadius: '4px',
            border: 'none',
            backgroundColor: 'transparent',
            color: 'var(--text-muted)',
            fontSize: '13px',
            lineHeight: 1,
            flexShrink: 0,
            cursor: isStreaming ? 'not-allowed' : 'pointer',
            padding: 0,
          }}
        >
          ×
        </button>
      </span>
    </div>
  );
}
