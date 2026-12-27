import React, { useEffect, useState } from 'react';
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
  } = useSession();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState<string>('');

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

  const handleSaveRename = async (id: string) => {
    if (editingTitle.trim()) {
      await renameHistorySession(id, editingTitle.trim());
    }
    setEditingId(null);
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
            padding: '4px 12px 16px',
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
                          fontSize: '12.5px',
                          fontWeight: 600,
                          color: 'var(--text-primary)',
                          lineHeight: 1.35,
                          wordBreak: 'break-word',
                        }}
                      >
                        {sess.title}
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
      </aside>
    </div>
  );
}
