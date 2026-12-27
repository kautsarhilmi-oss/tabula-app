import React, { useCallback, useRef, useState } from 'react';
import { extractPastedTabularFile } from '../../core/parsing/detectPastedTable';
import { useLanguage } from '../LanguageProvider';
import { useSession } from '../SessionProvider';
import { UploadStatus } from '../upload/UploadStatus';
import { UploadZone } from '../upload/UploadZone';

export interface ChatInputProps {
  onSend: (text: string) => Promise<void>;
  onStop: () => void;
  disabled: boolean;
  isStreaming: boolean;
}

const QUICK_TOOL_PILLS_ID = [
  {
    label: 'Cek Kualitas & Outlier',
    prompt:
      'Audit kebersihan data, baris ganda, sel kosong, dan deteksi nilai ekstrem (1.5×IQR) pada tabel ini.',
  },
  {
    label: 'Cari Faktor Penentu',
    prompt:
      'Urutkan kolom yang paling kuat memengaruhi hasil utama dengan analisis Korelasi Pearson pada tabel ini.',
  },
  {
    label: 'Uji Perbedaan Kelompok',
    prompt:
      "Jalankan uji hipotesis statistik (Welch's t-test, p-value, dan Cohen's d) antar kelompok utama pada tabel ini.",
  },
  {
    label: 'Rekomendasi Model Prediksi',
    prompt:
      'Evaluasi matriks pemilihan algoritma prediksi terbaik (XGBoost, Random Forest, CatBoost) beserta simulasi skor pada tabel ini.',
  },
];

const QUICK_TOOL_PILLS_EN = [
  {
    label: 'Data Quality & Outliers',
    prompt:
      'Audit data quality, duplicate rows, missing values, and detect extreme outliers (1.5×IQR) in this table. Respond in English.',
  },
  {
    label: 'Key Drivers (Correlation)',
    prompt:
      'Rank the columns that most strongly influence the primary metric using Pearson Correlation on this table. Respond in English.',
  },
  {
    label: 'Group Hypothesis Test',
    prompt:
      "Run a statistical hypothesis test (Welch's t-test, p-value, and Cohen's d) across the main groups in this table. Respond in English.",
  },
  {
    label: 'ML Model Recommendation',
    prompt:
      'Evaluate the best predictive modeling algorithms (XGBoost, Random Forest, CatBoost) with score simulation for this table. Respond in English.',
  },
];

export function ChatInput({
  onSend,
  onStop,
  disabled,
  isStreaming,
}: ChatInputProps): React.ReactElement {
  const { lang } = useLanguage();
  const quickToolPills = lang === 'en' ? QUICK_TOOL_PILLS_EN : QUICK_TOOL_PILLS_ID;
  const {
    uploadFile,
    appendUploadFile,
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
          await (i === 0 ? uploadFile(file) : appendUploadFile(file));
        }
      }
    },
    [appendUploadFile, isDbReady, uploadFile]
  );

  const handleQuickPillClick = useCallback(
    (promptText: string): void => {
      if (disabled) return;
      void onSend(promptText);
    },
    [disabled, onSend]
  );

  const handlePasteOnTextarea = useCallback(
    async (e: React.ClipboardEvent<HTMLTextAreaElement>): Promise<void> => {
      if (!isDbReady) return;
      const clipFiles = e.clipboardData?.files;
      if (clipFiles && clipFiles.length > 0) {
        e.preventDefault();
        const shouldAppend = tables.length > 0;
        for (let i = 0; i < clipFiles.length; i += 1) {
          const f = clipFiles[i];
          if (f) {
            await (shouldAppend || i > 0 ? appendUploadFile(f) : uploadFile(f));
          }
        }
        return;
      }

      // If textarea is currently empty and user pastes a pure Excel/Sheets TSV or CSV table block, load it directly as a table!
      if (!input.trim()) {
        const plain = e.clipboardData?.getData('text/plain') ?? '';
        const detected = extractPastedTabularFile(plain);
        if (detected && !detected.remainingPrompt) {
          e.preventDefault();
          await (tables.length > 0
            ? appendUploadFile(detected.file)
            : uploadFile(detected.file));
        }
      }
    },
    [appendUploadFile, input, isDbReady, tables.length, uploadFile]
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
            {quickToolPills.map((pill, idx) => (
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
            onPaste={(e) => {
              void handlePasteOnTextarea(e);
            }}
            placeholder={
              lang === 'en'
                ? tables.length === 0
                  ? "Type a command or 'try sample data'..."
                  : isStreaming
                    ? 'Queue your next question...'
                    : 'Ask an analytics question or request a chart...'
                : tables.length === 0
                  ? "Ketik perintah atau 'coba data contoh'..."
                  : isStreaming
                    ? 'Tulis perintah berikutnya ke antrian...'
                    : 'Tulis pertanyaan analisis atau buat grafik...'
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
              overflowY:
                input.includes('\n') || input.length > 72 ? 'auto' : 'hidden',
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
                  {lang === 'en' ? 'Queue' : 'Antrikan'}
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
                title={lang === 'en' ? 'Stop current generation' : 'Hentikan proses saat ini'}
              >
                {lang === 'en' ? 'Stop' : 'Berhenti'}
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
              title={lang === 'en' ? 'Run (Enter)' : 'Jalankan (Enter)'}
            >
              {lang === 'en' ? 'Run' : 'Jalankan'}
            </button>
          )}
        </div>

        <div style={{ marginTop: '6px' }}>
          <UploadStatus />
        </div>
      </div>
    </div>
  );
}
