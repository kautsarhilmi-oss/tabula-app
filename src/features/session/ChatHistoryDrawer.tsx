import React, { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../LanguageProvider';
import { useSession } from '../SessionProvider';

export interface ChatHistoryDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectSession?: () => void;
}

function formatShortTime(iso: string, lang: 'id' | 'en'): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString(lang === 'en' ? 'en-US' : 'id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function ChatHistoryDrawer({
  isOpen,
  onClose,
  onSelectSession,
}: ChatHistoryDrawerProps): React.ReactElement | null {
  const { lang } = useLanguage();
  const {
    activeSessionId,
    savedSessions,
    isDbReady,
    isLoadingHistorySession,
    startNewChat,
    openSavedSession,
    renameHistorySession,
    deleteHistorySession,
    exportAllHistoryBackup,
    importAllHistoryBackup,
  } = useSession();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState<string>('');
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [isBusyBackup, setIsBusyBackup] = useState<boolean>(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingId) {
          setEditingId(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingId, isOpen, onClose]);

  if (!isOpen) return null;

  const showNotice = (msg: string) => {
    setBackupNotice(msg);
    window.setTimeout(() => setBackupNotice((prev) => (prev === msg ? null : prev)), 4000);
  };

  const handleSaveRename = async (id: string) => {
    if (editingTitle.trim()) {
      await renameHistorySession(id, editingTitle.trim());
    }
    setEditingId(null);
  };

  const handleExportBackup = async () => {
    if (isBusyBackup) return;
    setIsBusyBackup(true);
    try {
      const count = await exportAllHistoryBackup();
      showNotice(
        lang === 'en'
          ? `Exported ${count} session(s) to .tabula.json backup.`
          : `Berhasil mengekspor ${count} sesi ke file cadangan .tabula.json.`
      );
    } catch {
      showNotice(
        lang === 'en'
          ? 'Failed to export backup file.'
          : 'Gagal mengekspor file cadangan.'
      );
    } finally {
      setIsBusyBackup(false);
    }
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsBusyBackup(true);
    try {
      const text = await file.text();
      const res = await importAllHistoryBackup(text);
      if (res.error) {
        showNotice(res.error);
      } else {
        showNotice(
          lang === 'en'
            ? `Imported ${res.importedCount} session(s) into History.`
            : `Berhasil mengimpor ${res.importedCount} sesi ke Riwayat.`
        );
      }
    } catch {
      showNotice(
        lang === 'en'
          ? 'Could not read backup file.'
          : 'Gagal membaca file cadangan.'
      );
    } finally {
      setIsBusyBackup(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'en' ? 'Analysis History' : 'Riwayat Analisis'}
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 120,
        backgroundColor: 'rgba(15, 23, 42, 0.42)',
        display: 'flex',
        justifyContent: 'flex-start',
      }}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(330px, 88vw)',
          height: '100%',
          backgroundColor: 'var(--bg-card)',
          borderRight: '1px solid var(--border-strong)',
          boxShadow: '8px 0 32px rgba(15, 23, 42, 0.18)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <input
          ref={importInputRef}
          type="file"
          accept=".json,.tabula.json"
          style={{ display: 'none' }}
          onChange={(e) => void handleImportBackup(e)}
        />

        {/* Drawer Header */}
        <div
          style={{
            padding: '14px 16px',
            borderBottom: '1px solid var(--border-light)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)' }}>
              {lang === 'en' ? 'Analysis History' : 'Riwayat Analisis'}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '1px' }}>
              {savedSessions.length}{' '}
              {lang === 'en' ? 'saved locally on this device' : 'tersimpan lokal di perangkat'}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'en' ? 'Close history' : 'Tutup riwayat'}
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '6px',
              border: '1px solid var(--border-light)',
              backgroundColor: 'var(--bg-muted)',
              color: 'var(--text-secondary)',
              fontSize: '15px',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            ×
          </button>
        </div>

        {/* New Chat Action */}
        <div style={{ padding: '12px 14px 10px' }}>
          <button
            type="button"
            disabled={!isDbReady || isLoadingHistorySession}
            onClick={() => {
              void startNewChat().then(() => {
                onSelectSession?.();
                onClose();
              });
            }}
            style={{
              width: '100%',
              padding: '9px 12px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: '#2563eb',
              color: '#ffffff',
              fontSize: '12.5px',
              fontWeight: 600,
              cursor: !isDbReady || isLoadingHistorySession ? 'wait' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            <span>+</span>
            <span>{lang === 'en' ? 'New Chat' : 'Chat Baru'}</span>
          </button>
          <div
            style={{
              marginTop: '8px',
              fontSize: '11px',
              color: 'var(--text-muted)',
              lineHeight: 1.4,
            }}
          >
            {lang === 'en'
              ? 'Auto-saved 100% locally in your browser without creating an account.'
              : 'Tersimpan otomatis 100% lokal di browser tanpa perlu membuat akun.'}
          </div>
        </div>

        {/* Saved Sessions List */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '4px 12px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          {savedSessions.length === 0 ? (
            <div
              style={{
                padding: '24px 14px',
                textAlign: 'center',
                borderRadius: '8px',
                border: '1px dashed var(--border-strong)',
                color: 'var(--text-muted)',
                fontSize: '12px',
                lineHeight: 1.5,
              }}
            >
              {lang === 'en'
                ? 'No saved chats yet. Your conversations and uploaded tables are automatically saved here.'
                : 'Belum ada riwayat tersimpan. Percakapan dan file yang Anda analisis akan otomatis tersimpan di sini.'}
            </div>
          ) : (
            savedSessions.map((sess) => {
              const isActive = sess.id === activeSessionId;
              const isEditing = editingId === sess.id;
              return (
                <div
                  key={sess.id}
                  style={{
                    borderRadius: '8px',
                    border: isActive
                      ? '1px solid #2563eb'
                      : '1px solid var(--border-light)',
                    backgroundColor: isActive ? 'var(--badge-blue-bg)' : 'var(--bg-muted)',
                    padding: '10px 11px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  {isEditing ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleSaveRename(sess.id);
                      }}
                      style={{ display: 'flex', gap: '6px' }}
                    >
                      <input
                        autoFocus
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          padding: '5px 8px',
                          borderRadius: '6px',
                          border: '1px solid #2563eb',
                          backgroundColor: 'var(--bg-card)',
                          color: 'var(--text-primary)',
                          fontSize: '12px',
                        }}
                      />
                      <button
                        type="submit"
                        style={{
                          padding: '5px 9px',
                          borderRadius: '6px',
                          border: 'none',
                          backgroundColor: '#2563eb',
                          color: '#ffffff',
                          fontSize: '11.5px',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        {lang === 'en' ? 'Save' : 'Simpan'}
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      disabled={!isDbReady || isLoadingHistorySession}
                      onClick={() => {
                        void openSavedSession(sess.id).then((ok) => {
                          if (ok) {
                            onSelectSession?.();
                            onClose();
                          }
                        });
                      }}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        padding: 0,
                        textAlign: 'left',
                        cursor: !isDbReady || isLoadingHistorySession ? 'wait' : 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                        width: '100%',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '6px',
                        }}
                      >
                        <span
                          style={{
                            fontSize: '12.5px',
                            fontWeight: 600,
                            color: 'var(--text-primary)',
                            lineHeight: 1.35,
                            wordBreak: 'break-word',
                          }}
                        >
                          {sess.title}
                        </span>
                        {sess.hasCustomDashboard && (
                          <span
                            style={{
                              fontSize: '9.5px',
                              fontWeight: 700,
                              padding: '1px 5px',
                              borderRadius: '4px',
                              backgroundColor: 'var(--badge-green-bg)',
                              color: 'var(--badge-green-text)',
                              flexShrink: 0,
                            }}
                            title={
                              lang === 'en'
                                ? 'Includes saved BI Dashboard layout'
                                : 'Menyimpan tata letak Dashboard BI'
                            }
                          >
                            BI
                          </span>
                        )}
                      </div>

                      {sess.fileNames.length > 0 && (
                        <div
                          style={{
                            fontSize: '11px',
                            color: 'var(--badge-blue-text)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {sess.fileNames.join(', ')}
                        </div>
                      )}

                      {sess.previewText && (
                        <div
                          style={{
                            fontSize: '11px',
                            color: 'var(--text-secondary)',
                            lineHeight: 1.35,
                            display: '-webkit-box',
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                          }}
                        >
                          {sess.previewText}
                        </div>
                      )}
                    </button>
                  )}

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '6px',
                      marginTop: '2px',
                    }}
                  >
                    <span style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                      {formatShortTime(sess.updatedAt, lang)} · {sess.messageCount}{' '}
                      {lang === 'en' ? 'msgs' : 'pesan'}
                    </span>
                    <div style={{ display: 'inline-flex', gap: '8px' }}>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(sess.id);
                          setEditingTitle(sess.title);
                        }}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          padding: 0,
                          color: 'var(--text-secondary)',
                          fontSize: '11px',
                          cursor: 'pointer',
                        }}
                      >
                        {lang === 'en' ? 'Rename' : 'Ubah'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void deleteHistorySession(sess.id);
                        }}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          padding: 0,
                          color: 'var(--badge-red-text)',
                          fontSize: '11px',
                          cursor: 'pointer',
                        }}
                      >
                        {lang === 'en' ? 'Delete' : 'Hapus'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Backup & Transfer Footer (.tabula.json) */}
        <div
          style={{
            padding: '10px 14px 12px',
            borderTop: '1px solid var(--border-light)',
            backgroundColor: 'var(--bg-muted)',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          {backupNotice && (
            <div style={{ fontSize: '11px', color: 'var(--badge-blue-text)', fontWeight: 500 }}>
              {backupNotice}
            </div>
          )}
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              disabled={isBusyBackup || savedSessions.length === 0}
              onClick={() => void handleExportBackup()}
              style={{
                flex: 1,
                padding: '6px 8px',
                borderRadius: '6px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-card)',
                color: 'var(--text-primary)',
                fontSize: '11.5px',
                fontWeight: 500,
                cursor: isBusyBackup || savedSessions.length === 0 ? 'not-allowed' : 'pointer',
                opacity: savedSessions.length === 0 ? 0.55 : 1,
              }}
              title={
                lang === 'en'
                  ? 'Export all saved sessions & datasets to a portable .tabula.json file'
                  : 'Ekspor seluruh riwayat sesi & data ke file cadangan .tabula.json'
              }
            >
              {lang === 'en' ? 'Export Backup' : 'Ekspor Riwayat'}
            </button>
            <button
              type="button"
              disabled={isBusyBackup}
              onClick={() => importInputRef.current?.click()}
              style={{
                flex: 1,
                padding: '6px 8px',
                borderRadius: '6px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-card)',
                color: 'var(--text-primary)',
                fontSize: '11.5px',
                fontWeight: 500,
                cursor: isBusyBackup ? 'wait' : 'pointer',
              }}
              title={
                lang === 'en'
                  ? 'Import sessions from a .tabula.json backup file'
                  : 'Impor riwayat sesi dari file cadangan .tabula.json'
              }
            >
              {lang === 'en' ? 'Import Backup' : 'Impor Riwayat'}
            </button>
          </div>
          <div style={{ fontSize: '10.5px', color: 'var(--text-muted)', textAlign: 'center' }}>
            {lang === 'en'
              ? 'Transfer history between laptop & phone via .tabula.json'
              : 'Pindah riwayat laptop ↔ HP lewat file .tabula.json'}
          </div>
        </div>
      </aside>
    </div>
  );
}
