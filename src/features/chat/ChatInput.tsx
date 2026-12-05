import React, { useCallback, useRef, useState } from 'react';
import { useSession } from '../SessionProvider';
import { UploadStatus } from '../upload/UploadStatus';
import { UploadZone } from '../upload/UploadZone';

export interface ChatInputProps {
  onSend: (text: string) => Promise<void>;
  onStop: () => void;
  disabled: boolean;
  isStreaming: boolean;
}

const QUICK_TOOL_PILLS = [
  {
    label: 'Uji Statistik & Hipotesis',
    prompt:
      "Jalankan analisis statistik lengkap & uji hipotesis (keputusan Tolak H0, arti p-value < 0.05, Welch's t-test, Cohen's d, dan grafik distribusi) pada tabel ini.",
  },
  {
    label: 'Model Prediksi & Korelasi',
    prompt:
      'Rekomendasikan algoritma model prediksi terbaik (XGBoost, Random Forest, CatBoost, atau Regresi) beserta alasan pemilihannya, feature importance, simulasi prediksi, dan kode Python untuk tabel ini.',
  },
  {
    label: 'Audit Kualitas & Outlier',
    prompt:
      'Audit kualitas data (Data Hygiene Score), deteksi outlier ekstrem (1.5×IQR), cek nilai kosong/duplikat, dan buatkan pipeline pembersihan ETL (SQL & Python) untuk tabel ini.',
  },
  {
    label: 'Rekapitulasi & Laporan',
    prompt:
      'Buatkan tabel rekapitulasi administrasi, daftar 10 baris prioritas teratas, serta ringkasan insight & rekomendasi strategis untuk Manager/BOD dari tabel ini.',
  },
];

export function ChatInput({
  onSend,
  onStop,
  disabled,
  isStreaming,
}: ChatInputProps): React.ReactElement {
  const {
    uploadFile,
    isDbReady,
    tables,
    queuedPrompts,
    removeQueuedPrompt,
    clearQueuedPrompts,
  } = useSession();
  const [input, setInput] = useState<string>('');
  const [isDraggingOverComposer, setIsDraggingOverComposer] = useState<boolean>(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const handleSubmit = useCallback(async (): Promise<void> => {
    const trimmed = input.trim();
    if (!trimmed || disabled) {
      return;
    }
    setInput('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    await onSend(trimmed);
  }, [disabled, input, onSend]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        void handleSubmit();
      }
    },
    [handleSubmit]
  );

  const handleDropOnComposer = useCallback(
    async (e: React.DragEvent<HTMLDivElement>): Promise<void> => {
      e.preventDefault();
      e.stopPropagation();
      setIsDraggingOverComposer(false);
      if (!isDbReady) return;
      const files = e.dataTransfer.files;
      if (!files || files.length === 0) return;
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        if (file) {
          await uploadFile(file);
        }
      }
    },
    [isDbReady, uploadFile]
  );

  const handleQuickPillClick = useCallback(
    (promptText: string): void => {
      if (disabled) return;
      void onSend(promptText);
    },
    [disabled, onSend]
  );

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOverComposer(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) {
          setIsDraggingOverComposer(false);
        }
      }}
      onDrop={(e) => {
        void handleDropOnComposer(e);
      }}
      style={{
        padding: '10px 20px 14px 20px',
        backgroundColor: 'var(--bg-card)',
        borderTop: '1px solid var(--border-light)',
        position: 'relative',
        zIndex: 20,
      }}
    >
      <div style={{ maxWidth: '840px', margin: '0 auto' }}>
        {/* Clean Queue Tray */}
        {queuedPrompts.length > 0 && (
          <div
            style={{
              marginBottom: '10px',
              padding: '8px 12px',
              borderRadius: '8px',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-muted)',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: '11.5px',
                fontWeight: 600,
                color: 'var(--text-secondary)',
              }}
            >
              <span>
                Antrian Perintah ({queuedPrompts.length} menunggu — dijalankan otomatis setelah proses saat ini selesai)
              </span>
              {queuedPrompts.length > 1 && (
                <button
                  type="button"
                  onClick={clearQueuedPrompts}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--badge-red-text)',
                    fontSize: '11px',
                    cursor: 'pointer',
                    padding: '1px 6px',
                  }}
                >
                  Hapus Semua
                </button>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {queuedPrompts.map((qText, idx) => (
                <div
                  key={`${idx}_${qText.slice(0, 18)}`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    padding: '5px 9px',
                    borderRadius: '6px',
                    backgroundColor: 'var(--bg-card)',
                    border: '1px solid var(--border-light)',
                    fontSize: '12px',
                    color: 'var(--text-body)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '7px',
                      overflow: 'hidden',
                    }}
                  >
                    <span
                      style={{
                        padding: '1px 6px',
                        borderRadius: '4px',
                        backgroundColor: 'var(--bg-subtle)',
                        color: 'var(--text-secondary)',
                        fontSize: '10.5px',
                        fontWeight: 600,
                        flexShrink: 0,
                      }}
                    >
                      #{idx + 1}
                    </span>
                    <span
                      style={{
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {qText}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => removeQueuedPrompt(idx)}
                    title="Hapus dari antrian"
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--text-muted)',
                      fontSize: '12px',
                      cursor: 'pointer',
                      padding: '2px 5px',
                      flexShrink: 0,
                    }}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Minimalist Action Tabs */}
        {tables.length > 0 && (
          <div
            style={{
              display: 'flex',
              gap: '6px',
              overflowX: 'auto',
              paddingBottom: '8px',
              scrollbarWidth: 'none',
            }}
          >
            {QUICK_TOOL_PILLS.map((pill, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => handleQuickPillClick(pill.prompt)}
                disabled={disabled}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  padding: '4px 11px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-light)',
                  backgroundColor: 'var(--bg-muted)',
                  color: 'var(--text-secondary)',
                  fontSize: '11.5px',
                  fontWeight: 500,
                  whiteSpace: 'nowrap',
                  cursor: disabled ? 'not-allowed' : 'pointer',
                  flexShrink: 0,
                }}
              >
                {pill.label}
              </button>
            ))}
          </div>
        )}

        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            gap: '8px',
            backgroundColor: 'var(--bg-card)',
            border: isDraggingOverComposer ? '1px solid #2563eb' : '1px solid var(--border-strong)',
            borderRadius: '8px',
            padding: '6px 8px',
          }}
        >
          <UploadZone />

          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              e.target.style.height = 'auto';
              e.target.style.height = `${Math.min(e.target.scrollHeight, 180)}px`;
            }}
            onKeyDown={handleKeyDown}
            placeholder={
              tables.length === 0
                ? 'Unggah berkas CSV atau Excel terlebih dahulu...'
                : isStreaming
                  ? 'Sedang memproses... Tulis perintah berikutnya untuk ditambahkan ke antrian...'
                  : 'Tulis pertanyaan analisis data, filter tabel, atau buat grafik...'
            }
            disabled={disabled}
            rows={1}
            style={{
              flex: 1,
              backgroundColor: 'transparent',
              border: 'none',
              outline: 'none',
              color: 'var(--text-primary)',
              fontSize: '13.5px',
              lineHeight: 1.5,
              resize: 'none',
              maxHeight: '180px',
              padding: '5px 6px',
              fontFamily: 'inherit',
            }}
          />

          {isStreaming ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
              {input.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleSubmit()}
                  disabled={disabled}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    height: '32px',
                    padding: '0 10px',
                    borderRadius: '6px',
                    backgroundColor: '#2563eb',
                    border: 'none',
                    color: 'var(--bg-card)',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Antrikan
                </button>
              )}

              <button
                type="button"
                onClick={onStop}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  height: '32px',
                  padding: '0 10px',
                  borderRadius: '6px',
                  backgroundColor: 'var(--badge-red-bg)',
                  border: '1px solid var(--badge-red-border)',
                  color: 'var(--badge-red-text)',
                  fontSize: '11.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
                title="Hentikan proses saat ini"
              >
                Berhenti
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={disabled || !input.trim()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                height: '32px',
                padding: '0 14px',
                borderRadius: '6px',
                backgroundColor: input.trim() ? '#2563eb' : 'var(--bg-subtle)',
                border: 'none',
                color: input.trim() ? '#ffffff' : 'var(--text-muted)',
                fontSize: '12px',
                fontWeight: 600,
                cursor: input.trim() && !disabled ? 'pointer' : 'not-allowed',
                flexShrink: 0,
              }}
              title="Jalankan (Enter)"
            >
              Jalankan
            </button>
          )}
        </div>

        <div
          style={{
            marginTop: '7px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '11px',
            color: 'var(--text-muted)',
            padding: '0 2px',
          }}
        >
          <UploadStatus />
          <span>
            {isStreaming
              ? 'Enter untuk menambah ke antrian · Shift+Enter baris baru'
              : 'Enter untuk kirim · Shift+Enter baris baru'}
          </span>
        </div>
      </div>
    </div>
  );
}
