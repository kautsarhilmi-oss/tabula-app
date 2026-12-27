import React, { useCallback } from 'react';
import { useLanguage } from '../LanguageProvider';
import { useSession } from '../SessionProvider';

export function DeleteSessionButton(): React.ReactElement | null {
  const { lang } = useLanguage();
  const { tables, messages, traces, startNewChat } = useSession();

  const hasData = tables.length > 0 || messages.length > 0 || traces.length > 0;

  const handleNewChat = useCallback(async (): Promise<void> => {
    await startNewChat();
  }, [startNewChat]);

  if (!hasData) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={() => {
        void handleNewChat();
      }}
      title={
        lang === 'en'
          ? 'Save current analysis to History and start a new chat'
          : 'Simpan analisis ini ke Riwayat dan mulai chat baru'
      }
      style={{
        height: '28px',
        padding: '0 10px',
        borderRadius: '6px',
        border: '1px solid var(--border-strong)',
        backgroundColor: 'var(--bg-card)',
        color: 'var(--text-primary)',
        fontSize: '11.5px',
        fontWeight: 600,
        cursor: 'pointer',
      }}
    >
      {lang === 'en' ? '+ New' : '+ Baru'}
    </button>
  );
}
