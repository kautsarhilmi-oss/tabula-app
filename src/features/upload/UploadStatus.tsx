import React from 'react';
import { useSession } from '../SessionProvider';

export function UploadStatus(): React.ReactElement | null {
  const {
    dbInitError,
    isUploading,
    uploadProgressLabel,
    uploadError,
    tables,
    removeTable,
    downloadTableCsv,
    isStreaming,
    downloadAllTablesExcel,
    exportResultsPdf,
  } = useSession();

  if (dbInitError) {
    return (
      <div
        style={{
          padding: '5px 10px',
          fontSize: '12px',
          color: 'var(--badge-red-text)',
          backgroundColor: 'var(--badge-red-bg)',
          border: '1px solid var(--badge-red-border)',
          borderRadius: '6px',
        }}
      >
        {dbInitError}
      </div>
    );
  }

  if (uploadError) {
    return (
      <div
        style={{
          padding: '5px 10px',
          fontSize: '12px',
          color: 'var(--badge-red-text)',
          backgroundColor: 'var(--badge-red-bg)',
          border: '1px solid var(--badge-red-border)',
          borderRadius: '6px',
        }}
      >
        {uploadError}
      </div>
    );
  }

  if (!isUploading && tables.length === 0) {
    return <span />;
  }

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        flexWrap: 'wrap',
      }}
    >
      {!isUploading && tables.length > 1 && (
        <>
          <button type="button" onClick={() => void downloadAllTablesExcel()} disabled={isStreaming}
            style={{ border: '1px solid var(--border-strong)', background: 'var(--bg-card)', color: 'var(--text-secondary)', borderRadius: 5, padding: '2px 7px', fontSize: 11, cursor: isStreaming ? 'not-allowed' : 'pointer' }}>
            Excel semua tabel
          </button>
        </>
      )}
      {!isUploading && tables.length > 0 && (
        <button type="button" onClick={exportResultsPdf} disabled={isStreaming}
          style={{ border: '1px solid var(--border-strong)', background: 'var(--bg-card)', color: 'var(--text-secondary)', borderRadius: 5, padding: '2px 7px', fontSize: 11, cursor: isStreaming ? 'not-allowed' : 'pointer' }}>
          Laporan PDF
        </button>
      )}
      {isUploading && (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '2px 8px',
            borderRadius: '4px',
            backgroundColor: 'var(--bg-subtle)',
            color: 'var(--text-secondary)',
            fontSize: '11.5px',
          }}
        >
          {uploadProgressLabel ?? 'Memuat berkas...'}
        </span>
      )}
      {tables.map((t) => (
        <span
          key={t.tableName}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '2px 6px 2px 8px',
            borderRadius: '5px',
            backgroundColor: 'var(--bg-subtle)',
            border: '1px solid var(--border-light)',
            color: 'var(--text-secondary)',
            fontSize: '11.5px',
            fontWeight: 500,
          }}
        >
          <span
            style={{
              width: '6px',
              height: '6px',
              borderRadius: '999px',
              backgroundColor: '#16a34a',
            }}
          />
          <span>{t.tableName}</span>
          <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>
            ({t.rowCount.toLocaleString()})
          </span>
          <button
            type="button"
            disabled={isStreaming}
            onClick={() => {
              void downloadTableCsv(t.tableName);
            }}
            title={`Unduh ${t.tableName}.csv`}
            style={{
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-card)',
              color: 'var(--text-secondary)',
              fontSize: '10px',
              fontWeight: 500,
              padding: '1px 5px',
              borderRadius: '4px',
              cursor: isStreaming ? 'not-allowed' : 'pointer',
            }}
          >
            CSV
          </button>
          <button
            type="button"
            disabled={isStreaming}
            onClick={() => {
              void removeTable(t.tableName);
            }}
            title="Hapus tabel"
            style={{
              border: 'none',
              backgroundColor: 'transparent',
              color: 'var(--text-muted)',
              fontSize: '12px',
              padding: '0 2px',
              cursor: isStreaming ? 'not-allowed' : 'pointer',
            }}
          >
            ×
          </button>
        </span>
      ))}
    </div>
  );
}
