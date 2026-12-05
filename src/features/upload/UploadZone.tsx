import React, { useCallback, useRef } from 'react';
import { useSession } from '../SessionProvider';

export function UploadZone(): React.ReactElement {
  const { uploadFile, isUploading, isDbReady } = useSession();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFiles = useCallback(
    async (files: FileList | null): Promise<void> => {
      if (!files || files.length === 0) {
        return;
      }
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        if (file) {
          await uploadFile(file);
        }
      }
    },
    [uploadFile]
  );

  const onInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>): void => {
      void handleFiles(e.target.files);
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
        accept=".csv,.xlsx,.xls"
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
        title="Unggah file CSV atau Excel"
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
    </>
  );
}
