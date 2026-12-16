import React, { useCallback, useRef } from 'react';
import { useSession } from '../SessionProvider';

export function UploadZone(): React.ReactElement {
  const { uploadFile, appendUploadFile, importPublicCsv, isUploading, isDbReady } = useSession();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const appendModeRef = useRef(false);

  const handleFiles = useCallback(
    async (files: FileList | null, append = false): Promise<void> => {
      if (!files || files.length === 0) {
        return;
      }
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        if (file) {
          await (append || i > 0 ? appendUploadFile(file) : uploadFile(file));
        }
      }
    },
    [appendUploadFile, uploadFile]
  );

  const onInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>): void => {
      void handleFiles(e.target.files, appendModeRef.current);
      appendModeRef.current = false;
      e.target.value = '';
    },
    [handleFiles]
  );

  const disabled = isUploading || !isDbReady;

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,.tsv,.xlsx,.xls,.parquet,.json,.jsonl,.ndjson"
        multiple
        onChange={onInputChange}
        style={{ display: 'none' }}
        disabled={disabled}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (!disabled) {
            fileInputRef.current?.click();
          }
        }}
        title="Unggah berkas CSV, Excel, Parquet, atau JSON"
        style={{
          width: '32px',
          height: '32px',
          borderRadius: '6px',
          border: '1px solid var(--border-strong)',
          backgroundColor: 'var(--bg-muted)',
          color: disabled ? 'var(--text-muted)' : 'var(--text-secondary)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: disabled ? 'not-allowed' : 'pointer',
          flexShrink: 0,
        }}
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12 5v14M5 12h14" />
        </svg>
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (!disabled && fileInputRef.current) {
            appendModeRef.current = true;
            fileInputRef.current.click();
          }
        }}
        title="Tambahkan file ke sesi analisis"
        aria-label="Tambahkan file"
        style={{
          width: '32px', height: '32px', borderRadius: '6px',
          border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)',
          color: disabled ? 'var(--text-muted)' : 'var(--text-secondary)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          cursor: disabled ? 'not-allowed' : 'pointer', flexShrink: 0,
        }}
      >
        <span style={{ fontSize: 10, fontWeight: 700 }}>+2</span>
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          const sourceUrl = window.prompt('Tempel tautan HTTPS langsung ke berkas CSV/TSV publik. Tautan dan waktu pengambilan dicatat pada audit ekspor.');
          if (sourceUrl?.trim()) void importPublicCsv(sourceUrl);
        }}
        title="Impor data pembanding dari sumber publik CSV/TSV"
        aria-label="Impor sumber publik"
        style={{ height: '32px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-muted)', color: disabled ? 'var(--text-muted)' : 'var(--text-secondary)', padding: '0 7px', fontSize: '10px', cursor: disabled ? 'not-allowed' : 'pointer', flexShrink: 0 }}
      >
        URL publik
      </button>
    </>
  );
}
