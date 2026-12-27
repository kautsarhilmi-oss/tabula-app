import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  decodeShareableDashboardHash,
  type SharedDashboardPayload,
} from '../core/bi/workspaces';
import { DEEPSEEK_MODELS, type DeepSeekModelOptionId } from '../core/constants';
import {
  checkGeminiKeyHealth,
  checkServerProxyStatus,
  detectProviderFromApiKey,
  getConfiguredApiKey,
  type GeminiKeyHealth,
} from '../core/deepseek/client';
import { ChatPanel } from './chat/ChatPanel';
import { ErrorBoundary } from './ErrorBoundary';
import { useLanguage } from './LanguageProvider';
import { ChatHistoryDrawer } from './session/ChatHistoryDrawer';
import { DeleteSessionButton } from './session/DeleteSessionButton';
import { SessionInfo } from './session/SessionInfo';
import { useSession } from './SessionProvider';
import { TracePanel } from './trace/TracePanel';

const DashboardStudio = lazy(() => import('./bi/DashboardStudio'));
const DataStudio = lazy(() => import('./studio/DataStudio'));

export function AppShell(): React.ReactElement {
  const { lang, toggleLang, t } = useLanguage();
  const {
    apiKeyOverride,
    setApiKeyOverride,
    selectedModel,
    setSelectedModel,
    messages,
    savedSessions,
  } = useSession();

  const [sharedPayload, setSharedPayload] = useState<SharedDashboardPayload | null>(() =>
    typeof window !== 'undefined' ? decodeShareableDashboardHash(window.location.hash) : null
  );
  const [activeView, setActiveView] = useState<'chat' | 'bi' | 'studio'>(() =>
    typeof window !== 'undefined' && decodeShareableDashboardHash(window.location.hash)
      ? 'bi'
      : 'chat'
  );
  const [showHistoryDrawer, setShowHistoryDrawer] = useState<boolean>(false);
  const [showKeyModal, setShowKeyModal] = useState<boolean>(false);
  const [showEvalModal, setShowEvalModal] = useState<boolean>(false);
  const [draftKey, setDraftKey] = useState<string>(apiKeyOverride);
  const [uiTheme, setUiTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('tabula_ui_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const keyFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onHashChange = (): void => {
      const parsed = decodeShareableDashboardHash(window.location.hash);
      if (parsed) {
        setSharedPayload(parsed);
        setActiveView('bi');
      }
    };
    const onOpenBi = (): void => setActiveView('bi');
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('tabula-open-bi', onOpenBi);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('tabula-open-bi', onOpenBi);
    };
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', uiTheme);
    try {
      localStorage.setItem('tabula_ui_theme', uiTheme);
    } catch {
      // ignore storage errors
    }
    window.dispatchEvent(new CustomEvent('tabula-theme-change', { detail: uiTheme }));
  }, [uiTheme]);

  const toggleTheme = useCallback((): void => {
    setUiTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const effectiveKey = getConfiguredApiKey(apiKeyOverride);
  const hasValidKey =
    effectiveKey.length > 0 && effectiveKey !== 'sk-your-deepseek-api-key-here';
  const detectedProvider = detectProviderFromApiKey(draftKey || effectiveKey);
  const effectiveProvider = detectProviderFromApiKey(effectiveKey);
  const isGeminiProvider = effectiveProvider === 'gemini';
  const [geminiHealth, setGeminiHealth] = useState<GeminiKeyHealth | 'checking'>(
    'checking'
  );
  const [serverProxyConfigured, setServerProxyConfigured] = useState<boolean>(false);
  const [swUpdateReg, setSwUpdateReg] = useState<ServiceWorkerRegistration | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  useEffect(() => {
    const handleOffline = (): void => setIsOffline(true);
    const handleOnline = (): void => {
      setIsOffline(false);
      void checkServerProxyStatus().then((st) => {
        setServerProxyConfigured(st.configured);
      });
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  useEffect(() => {
    const onSwUpdate = (e: Event): void => {
      const custom = e as CustomEvent<ServiceWorkerRegistration>;
      if (custom.detail) {
        setSwUpdateReg(custom.detail);
      }
    };
    window.addEventListener('tabula-sw-update', onSwUpdate);
    return () => window.removeEventListener('tabula-sw-update', onSwUpdate);
  }, []);

  useEffect(() => {
    if (isOffline) return;
    let cancelled = false;
    void checkServerProxyStatus().then((st) => {
      if (!cancelled) {
        setServerProxyConfigured(st.configured);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOffline]);

  useEffect(() => {
    if (!hasValidKey) {
      setGeminiHealth('invalid');
      return;
    }
    if (isOffline) {
      setGeminiHealth('unreachable');
      return;
    }
    if (!isGeminiProvider) {
      setGeminiHealth('checking');
      return;
    }
    let cancelled = false;
    setGeminiHealth('checking');
    void checkGeminiKeyHealth(effectiveKey).then((health) => {
      if (!cancelled) {
        setGeminiHealth(health);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [effectiveKey, hasValidKey, isGeminiProvider, isOffline]);

  const connectionState:
    | 'offline'
    | 'missing'
    | 'checking'
    | 'invalid'
    | 'unreachable'
    | 'valid' = isOffline
    ? 'offline'
    : !hasValidKey
      ? serverProxyConfigured
        ? 'valid'
        : 'missing'
      : isGeminiProvider
        ? geminiHealth
        : 'valid';

  const connectionLabel =
    connectionState === 'offline'
      ? t.connOffline
      : connectionState === 'missing'
        ? t.connApi
        : connectionState === 'checking'
          ? t.connChecking
          : connectionState === 'invalid'
            ? t.connRejected
            : connectionState === 'unreachable'
              ? t.connLocal
              : t.connActive;

  const connectionColor =
    connectionState === 'valid'
      ? '#16a34a'
      : connectionState === 'offline'
        ? '#0d9488'
        : connectionState === 'invalid'
          ? '#dc2626'
          : '#d97706';

  const connectionTitle =
    connectionState === 'offline'
      ? t.connOfflineTitle
      : connectionState === 'valid'
        ? `${t.connValidTitle} (${effectiveProvider})`
        : connectionState === 'invalid'
          ? t.connInvalidTitle
          : connectionState === 'unreachable'
            ? t.connUnreachableTitle
            : connectionState === 'checking'
              ? t.connCheckingTitle
              : t.connMissingTitle;

  const completedTurns = messages.filter(
    (m) => m.role === 'assistant' && !m.isStreaming && m.content.trim().length > 0
  ).length;

  const handleSaveKey = useCallback((): void => {
    setApiKeyOverride(draftKey.trim());
    setShowKeyModal(false);
  }, [draftKey, setApiKeyOverride]);

  const handleKeyFileUpload = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;

      const text = await file.text();
      const match = text.match(/(?:sk-or-v1-|sk-|gsk_|AIza|AQ\.)[a-zA-Z0-9._-]+/);
      const extracted = match ? match[0] : text.trim();
      setDraftKey(extracted);
      setApiKeyOverride(extracted);
      setShowKeyModal(false);
    },
    [setApiKeyOverride]
  );

  return (
    <div
      style={{
        height: '100dvh',
        width: '100vw',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: 'var(--bg-app)',
        color: 'var(--text-primary)',
      }}
    >
      <header
        style={{
          minHeight: '48px',
          padding: '7px 12px',
          backgroundColor: 'var(--bg-card)',
          borderBottom: '1px solid var(--border-light)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '6px',
          flexShrink: 0,
          position: 'relative',
          zIndex: 50,
        }}
      >
        {/* Left: Brand + Active File */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            minWidth: 0,
            maxWidth: '100%',
            flexWrap: 'wrap',
          }}
        >
          <button
            type="button"
            onClick={() => setShowHistoryDrawer(true)}
            aria-label={lang === 'en' ? 'Open Analysis History' : 'Buka Riwayat Analisis'}
            title={
              lang === 'en'
                ? `Analysis History (${savedSessions.length})`
                : `Riwayat Analisis (${savedSessions.length})`
            }
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '4px',
              height: '28px',
              padding: savedSessions.length > 0 ? '0 7px' : '0 6px',
              borderRadius: '6px',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-card)',
              color: 'var(--text-secondary)',
              fontSize: '11px',
              fontWeight: 600,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d="M9 4v16" />
            </svg>
            {savedSessions.length > 0 && <span>{savedSessions.length}</span>}
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexShrink: 0 }}>
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#2563eb"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <path d="M3 9h18M9 21V9" />
            </svg>
            <span
              style={{
                fontWeight: 700,
                fontSize: '14.5px',
                color: 'var(--text-primary)',
                letterSpacing: '-0.02em',
              }}
            >
              Tabula
            </span>
          </div>
          <div
            style={{
              display: 'inline-flex',
              gap: '2px',
              padding: '2px',
              borderRadius: '6px',
              backgroundColor: 'var(--bg-subtle)',
              border: '1px solid var(--border-light)',
            }}
          >
            <button
              type="button"
              onClick={() => setActiveView('chat')}
              style={{
                padding: '3px 9px',
                borderRadius: '4px',
                border: 'none',
                backgroundColor: activeView === 'chat' ? 'var(--bg-card)' : 'transparent',
                color: activeView === 'chat' ? 'var(--text-primary)' : 'var(--text-muted)',
                fontSize: '11.5px',
                fontWeight: activeView === 'chat' ? 600 : 500,
                cursor: 'pointer',
              }}
            >
              {t.navChat}
            </button>
            <button
              type="button"
              onClick={() => setActiveView('bi')}
              style={{
                padding: '3px 9px',
                borderRadius: '4px',
                border: 'none',
                backgroundColor: activeView === 'bi' ? 'var(--bg-card)' : 'transparent',
                color: activeView === 'bi' ? '#2563eb' : 'var(--text-muted)',
                fontSize: '11.5px',
                fontWeight: activeView === 'bi' ? 600 : 500,
                cursor: 'pointer',
              }}
            >
              {t.navBi}
            </button>
            <button
              type="button"
              onClick={() => setActiveView('studio')}
              style={{
                padding: '3px 9px',
                borderRadius: '4px',
                border: 'none',
                backgroundColor: activeView === 'studio' ? 'var(--bg-card)' : 'transparent',
                color: activeView === 'studio' ? '#0d9488' : 'var(--text-muted)',
                fontSize: '11.5px',
                fontWeight: activeView === 'studio' ? 600 : 500,
                cursor: 'pointer',
              }}
              title={
                lang === 'en'
                  ? 'Stats Lab (SPSS Alt) & Data Prep (Power Query Alt)'
                  : 'Lab Statistik (Pengganti SPSS) & Data Prep (Pengganti Power Query)'
              }
            >
              Lab & Prep
            </button>
          </div>
          <SessionInfo />
        </div>

        {/* Right: Language, Theme Switcher, Audit, Mode, API, Reset */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          {swUpdateReg && (
            <button
              type="button"
              onClick={() => {
                swUpdateReg.waiting?.postMessage('SKIP_WAITING');
                setTimeout(() => window.location.reload(), 200);
              }}
              style={{
                padding: '4px 9px',
                borderRadius: '6px',
                border: '1px solid #2563eb',
                backgroundColor: 'var(--badge-blue-bg)',
                color: 'var(--badge-blue-text)',
                fontSize: '11.5px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
              title={t.swUpdateBanner}
            >
              {t.swUpdateBtn}
            </button>
          )}

          {/* Compact ID / EN Language Switcher */}
          <button
            type="button"
            onClick={toggleLang}
            aria-label={lang === 'id' ? 'Switch language to English' : 'Ubah bahasa ke Bahasa Indonesia'}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              height: '28px',
              padding: '0 8px',
              borderRadius: '6px',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-card)',
              color: 'var(--text-primary)',
              fontSize: '11px',
              fontWeight: 700,
              letterSpacing: '0.03em',
              cursor: 'pointer',
            }}
            title={lang === 'id' ? 'Switch to English (EN)' : 'Ganti ke Bahasa Indonesia (ID)'}
          >
            {lang === 'id' ? 'EN' : 'ID'}
          </button>

          {/* Compact Icon-Only Light / Dark Theme Toggle Button */}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={uiTheme === 'light' ? t.themeToDark : t.themeToLight}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '30px',
              height: '28px',
              padding: 0,
              borderRadius: '6px',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-card)',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
            }}
            title={uiTheme === 'light' ? t.themeToDark : t.themeToLight}
          >
            {uiTheme === 'light' ? (
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            ) : (
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="5" />
                <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
              </svg>
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowEvalModal(true)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 9px',
              height: '28px',
              borderRadius: '6px',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-card)',
              color: 'var(--text-secondary)',
              fontSize: '11.5px',
              fontWeight: 500,
              cursor: 'pointer',
            }}
            title={
              lang === 'en'
                ? 'Performance, Privacy & Faithfulness Audit Panel'
                : 'Panel Audit Performa, Keamanan Privasi & Akurasi Sistem'
            }
          >
            <span>
              {lang === 'en' ? 'System Audit' : 'Audit Sistem'}
              {completedTurns > 0 ? ` (${completedTurns})` : ''}
            </span>
          </button>

          {/* Segmented Mode Selector */}
          <div
            style={{
              display: 'inline-flex',
              gap: '2px',
              padding: '2px',
              borderRadius: '6px',
              backgroundColor: 'var(--bg-subtle)',
              border: '1px solid var(--border-light)',
            }}
          >
            {DEEPSEEK_MODELS.map((m) => {
              const active = selectedModel === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedModel(m.id as DeepSeekModelOptionId)}
                  style={{
                    padding: '3px 8px',
                    borderRadius: '4px',
                    border: 'none',
                    backgroundColor: active ? 'var(--bg-card)' : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                    fontSize: '11.5px',
                    fontWeight: active ? 600 : 500,
                    cursor: 'pointer',
                  }}
                >
                  {m.id === 'deepseek-v4-flash'
                    ? lang === 'en'
                      ? 'Fast'
                      : 'Cepat'
                    : lang === 'en'
                      ? 'Deep'
                      : 'Lengkap'}
                </button>
              );
            })}
          </div>

          {/* API Connection Button */}
          <button
            type="button"
            onClick={() => {
              setDraftKey(apiKeyOverride);
              setShowKeyModal((prev) => !prev);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 9px',
              height: '28px',
              borderRadius: '6px',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-card)',
              color: 'var(--text-secondary)',
              fontSize: '11.5px',
              fontWeight: 500,
              cursor: 'pointer',
            }}
            title={connectionTitle}
          >
            <span
              style={{
                width: '7px',
                height: '7px',
                borderRadius: '999px',
                backgroundColor: connectionColor,
              }}
            />
            {connectionLabel}
          </button>

          <DeleteSessionButton />
        </div>

        {/* API Key Popover Modal */}
        {showKeyModal && (
          <div
            style={{
              position: 'absolute',
              top: '54px',
              right: '12px',
              width: 'min(360px, calc(100vw - 24px))',
              boxSizing: 'border-box',
              padding: '16px',
              borderRadius: '10px',
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--border-strong)',
              boxShadow: '0 10px 25px rgba(0, 0, 0, 0.2)',
              zIndex: 100,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '6px',
              }}
            >
              <span
                style={{
                  fontSize: '13px',
                  fontWeight: 600,
                  color: 'var(--text-primary)',
                }}
              >
                Konfigurasi Koneksi API
              </span>
              <span
                style={{
                  fontSize: '10.5px',
                  padding: '2px 7px',
                  borderRadius: '4px',
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--text-secondary)',
                  fontWeight: 600,
                  textTransform: 'uppercase',
                }}
              >
                {detectedProvider}
              </span>
            </div>
            <div
              style={{
                fontSize: '12px',
                color: 'var(--text-muted)',
                marginBottom: '10px',
                lineHeight: 1.45,
              }}
            >
              Mendukung kunci koneksi Google Gemini, Groq, DeepSeek, atau OpenRouter.
            </div>

            {isGeminiProvider && (
              <div
                style={{
                  marginBottom: '10px',
                  padding: '7px 9px',
                  borderRadius: '6px',
                  border: `1px solid ${
                    geminiHealth === 'valid'
                      ? 'var(--badge-green-border)'
                      : geminiHealth === 'invalid'
                        ? 'var(--badge-red-border)'
                        : 'var(--badge-amber-border)'
                  }`,
                  backgroundColor:
                    geminiHealth === 'valid'
                      ? 'var(--badge-green-bg)'
                      : geminiHealth === 'invalid'
                        ? 'var(--badge-red-bg)'
                        : 'var(--badge-amber-bg)',
                  color:
                    geminiHealth === 'valid'
                      ? 'var(--badge-green-text)'
                      : geminiHealth === 'invalid'
                        ? 'var(--badge-red-text)'
                        : 'var(--badge-amber-text)',
                  fontSize: '11.5px',
                  lineHeight: 1.4,
                }}
              >
                {geminiHealth === 'valid' && 'Kunci Gemini terverifikasi dan siap dipakai.'}
                {geminiHealth === 'checking' && 'Sedang memeriksa kunci Gemini ke server...'}
                {geminiHealth === 'invalid' &&
                  'Kunci Gemini ditolak server (401/403). Ganti dengan kunci baru, atau tetap lanjut dengan mode lokal.'}
                {geminiHealth === 'unreachable' &&
                  'Server Gemini belum bisa dihubungi. Mode lokal tetap berjalan.'}
              </div>
            )}

            <input
              type="password"
              value={draftKey}
              onChange={(e) => setDraftKey(e.target.value)}
              placeholder="Masukkan API Key..."
              style={{
                width: '100%',
                padding: '8px 10px',
                borderRadius: '6px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-muted)',
                color: 'var(--text-primary)',
                fontSize: '12.5px',
                marginBottom: '12px',
                outline: 'none',
              }}
            />

            <input
              ref={keyFileInputRef}
              type="file"
              accept=".txt,.env,.key"
              onChange={(e) => {
                void handleKeyFileUpload(e);
              }}
              style={{ display: 'none' }}
            />

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
              }}
            >
              <button
                type="button"
                onClick={() => keyFileInputRef.current?.click()}
                style={{
                  padding: '6px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-card)',
                  color: 'var(--text-secondary)',
                  fontSize: '11.5px',
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                Muat dari File
              </button>

              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  onClick={() => setShowKeyModal(false)}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-strong)',
                    backgroundColor: 'var(--bg-card)',
                    color: 'var(--text-muted)',
                    fontSize: '11.5px',
                    cursor: 'pointer',
                  }}
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleSaveKey}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: '#2563eb',
                    color: '#ffffff',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Simpan
                </button>
              </div>
            </div>
          </div>
        )}
      </header>

      {isOffline && (
        <div
          role="status"
          style={{
            padding: '5px 14px',
            backgroundColor: 'var(--badge-blue-bg)',
            borderBottom: '1px solid var(--badge-blue-border)',
            color: 'var(--badge-blue-text)',
            fontSize: '11.5px',
            fontWeight: 500,
            textAlign: 'center',
            flexShrink: 0,
          }}
        >
          {t.offlineBanner}
        </div>
      )}

      <main
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          overflow: 'hidden',
        }}
      >
        {activeView === 'bi' ? (
          <ErrorBoundary>
            <Suspense
              fallback={
                <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
                  {t.loadingBi}
                </div>
              }
            >
              <DashboardStudio
                sharedPayload={sharedPayload}
                onExitSharedView={() => {
                  setSharedPayload(null);
                  if (window.location.hash.startsWith('#share=')) {
                    window.history.replaceState(null, '', window.location.pathname);
                  }
                }}
              />
            </Suspense>
          </ErrorBoundary>
        ) : activeView === 'studio' ? (
          <ErrorBoundary>
            <Suspense
              fallback={
                <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
                  {lang === 'en' ? 'Loading Stats Lab & Data Prep...' : 'Memuat Lab Statistik & Data Prep...'}
                </div>
              }
            >
              <DataStudio />
            </Suspense>
          </ErrorBoundary>
        ) : (
          <ChatPanel />
        )}
        <ChatHistoryDrawer
          isOpen={showHistoryDrawer}
          onClose={() => setShowHistoryDrawer(false)}
          onSelectSession={() => setActiveView('chat')}
        />
        <TracePanel
          isOpen={showEvalModal}
          onClose={() => setShowEvalModal(false)}
        />
      </main>
    </div>
  );
}
