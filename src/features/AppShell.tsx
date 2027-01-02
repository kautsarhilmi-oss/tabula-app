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
  const [showAboutModal, setShowAboutModal] = useState<boolean>(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<{
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
  } | null>(null);
  const [showAuditButton, setShowAuditButton] = useState<boolean>(() => {
    try {
      return localStorage.getItem('tabula_show_audit_btn') !== 'false';
    } catch {
      return true;
    }
  });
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
    const onBeforeInstall = (e: Event): void => {
      e.preventDefault();
      setDeferredInstallPrompt(
        e as unknown as {
          prompt: () => Promise<void>;
          userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
        }
      );
    };
    const onAppInstalled = (): void => {
      setDeferredInstallPrompt(null);
    };
    window.addEventListener('tabula-sw-update', onSwUpdate);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('tabula-sw-update', onSwUpdate);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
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
              width="22"
              height="22"
              viewBox="0 0 64 64"
              fill="none"
              aria-hidden="true"
              style={{ borderRadius: '6px', flexShrink: 0 }}
            >
              <defs>
                <linearGradient id="tabulaNavBg" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#0b192c" />
                  <stop offset="52%" stopColor="#0f2940" />
                  <stop offset="100%" stopColor="#0d3b46" />
                </linearGradient>
                <radialGradient id="tabulaNavGlow" cx="76%" cy="26%" r="62%">
                  <stop offset="0%" stopColor="#2dd4bf" stopOpacity="0.34" />
                  <stop offset="55%" stopColor="#2563eb" stopOpacity="0.14" />
                  <stop offset="100%" stopColor="#0b192c" stopOpacity="0" />
                </radialGradient>
                <linearGradient id="tabulaNavTop" x1="12" y1="16" x2="43" y2="25" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#ffffff" />
                  <stop offset="100%" stopColor="#e0f7fa" />
                </linearGradient>
                <linearGradient id="tabulaNavStem" x1="30.5" y1="27" x2="30.5" y2="51" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#ffffff" />
                  <stop offset="100%" stopColor="#cbd5e1" />
                </linearGradient>
                <linearGradient id="tabulaNavSpark" x1="41" y1="13" x2="53" y2="26" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#34d399" />
                  <stop offset="50%" stopColor="#2dd4bf" />
                  <stop offset="100%" stopColor="#38bdf8" />
                </linearGradient>
              </defs>
              <rect width="64" height="64" rx="14" fill="url(#tabulaNavBg)" />
              <rect width="64" height="64" rx="14" fill="url(#tabulaNavGlow)" />
              <path
                d="M14.5 16 H40.0 C41.5 16 42.4 17.5 41.8 18.8 L39.8 23.3 C39.4 24.2 38.5 24.8 37.5 24.8 H14.5 C13.1 24.8 12 23.7 12 22.3 V18.5 C12 17.1 13.1 16 14.5 16 Z"
                fill="url(#tabulaNavTop)"
              />
              <path
                d="M25.6 31.0 C25.6 30.0 26.2 29.1 27.1 28.7 L32.7 26.4 C34.0 25.8 35.4 26.8 35.4 28.2 V47.3 C35.4 48.8 34.2 50.0 32.7 50.0 H28.3 C26.8 50.0 25.6 48.8 25.6 47.3 Z"
                fill="url(#tabulaNavStem)"
              />
              <path
                d="M46.6 13.6 C47.3 17.4 49.0 19.1 52.8 19.8 C49.0 20.5 47.3 22.2 46.6 26.0 C45.9 22.2 44.2 20.5 40.4 19.8 C44.2 19.1 45.9 17.4 46.6 13.6 Z"
                fill="url(#tabulaNavSpark)"
              />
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

          {deferredInstallPrompt && (
            <button
              type="button"
              onClick={() => {
                void deferredInstallPrompt.prompt().then(() => {
                  setDeferredInstallPrompt(null);
                });
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                height: '28px',
                padding: '0 9px',
                borderRadius: '6px',
                border: '1px solid #0d9488',
                backgroundColor: 'rgba(13, 148, 136, 0.12)',
                color: '#0d9488',
                fontSize: '11.5px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
              title={
                lang === 'en'
                  ? 'Install Tabula as an offline-ready app on your device'
                  : 'Instal Tabula sebagai aplikasi offline di perangkat Anda'
              }
            >
              {lang === 'en' ? 'Install App' : 'Instal'}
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

          {/* Compact About & Data Security Info Button */}
          <button
            type="button"
            onClick={() => setShowAboutModal(true)}
            aria-label={lang === 'en' ? 'About Tabula & Data Security' : 'Tentang Tabula & Keamanan Data'}
            title={lang === 'en' ? 'About Tabula & Data Security' : 'Tentang Tabula & Keamanan Data'}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '28px',
              height: '28px',
              padding: 0,
              borderRadius: '6px',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-card)',
              color: 'var(--text-secondary)',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            i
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

          {showAuditButton && (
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
          )}

          {/* API Connection & Settings Button */}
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

            {/* Compact Preferences: Model (Default Pro) & System Audit Header Visibility */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                padding: '10px',
                marginBottom: '12px',
                borderRadius: '8px',
                backgroundColor: 'var(--bg-muted)',
                border: '1px solid var(--border-light)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <span style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                  {lang === 'en' ? 'AI Reasoning Mode' : 'Mode Analisis AI'}
                </span>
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
                          fontSize: '11px',
                          fontWeight: active ? 600 : 500,
                          cursor: 'pointer',
                        }}
                      >
                        {m.id === 'deepseek-v4-flash'
                          ? lang === 'en'
                            ? 'Fast'
                            : 'Cepat'
                          : lang === 'en'
                            ? 'Pro (Default)'
                            : 'Lengkap (Pro)'}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <span style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                  {lang === 'en' ? 'System Audit Button' : 'Tombol Audit Sistem'}
                </span>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAuditButton((prev) => {
                        const next = !prev;
                        try {
                          localStorage.setItem('tabula_show_audit_btn', String(next));
                        } catch {
                          // ignore storage errors
                        }
                        return next;
                      });
                    }}
                    style={{
                      padding: '3px 9px',
                      borderRadius: '5px',
                      border: '1px solid var(--border-strong)',
                      backgroundColor: showAuditButton ? 'var(--badge-blue-bg)' : 'var(--bg-card)',
                      color: showAuditButton ? 'var(--badge-blue-text)' : 'var(--text-muted)',
                      fontSize: '11px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {showAuditButton
                      ? lang === 'en'
                        ? 'Shown'
                        : 'Tampil'
                      : lang === 'en'
                        ? 'Hidden'
                        : 'Sembunyi'}
                  </button>
                  {!showAuditButton && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowKeyModal(false);
                        setShowEvalModal(true);
                      }}
                      style={{
                        padding: '3px 8px',
                        borderRadius: '5px',
                        border: 'none',
                        backgroundColor: '#2563eb',
                        color: '#ffffff',
                        fontSize: '11px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {lang === 'en' ? 'Open' : 'Buka'}
                    </button>
                  )}
                </div>
              </div>
            </div>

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

        {showAboutModal && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={lang === 'en' ? 'About Tabula & Data Security' : 'Tentang Tabula & Keamanan Data'}
            onClick={() => setShowAboutModal(false)}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 130,
              backgroundColor: 'rgba(15, 23, 42, 0.45)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                width: 'min(520px, 100%)',
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border-strong)',
                borderRadius: '12px',
                padding: '20px',
                boxShadow: '0 20px 45px rgba(15, 23, 42, 0.25)',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <div>
                  <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {lang === 'en' ? 'About Tabula & Data Security' : 'Tentang Tabula & Keamanan Data'}
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                    Tabula v2.5 · Local-First Analytics, BI, Stats Lab &amp; Data Prep
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAboutModal(false)}
                  aria-label="Close"
                  style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-light)',
                    backgroundColor: 'var(--bg-muted)',
                    color: 'var(--text-secondary)',
                    fontSize: '15px',
                    cursor: 'pointer',
                  }}
                >
                  ×
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '8px', fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                <div style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: 'var(--bg-muted)', border: '1px solid var(--border-light)' }}>
                  <strong style={{ color: 'var(--text-primary)' }}>
                    1. Zero Raw-Row Exposure (UU PDP Ready)
                  </strong>
                  <div style={{ marginTop: '2px' }}>
                    {lang === 'en'
                      ? 'All CSV, Excel, Parquet, JSON, and Google Sheets rows are processed 100% locally inside your browser using DuckDB-WASM & IndexedDB. Raw rows are never stored on our servers or sent to AI models.'
                      : 'Seluruh baris CSV, Excel, Parquet, JSON, dan Google Sheets diproses 100% lokal di browser Anda memakai DuckDB-WASM & IndexedDB. Baris data mentah tidak pernah disimpan di server atau dikirim ke model AI.'}
                  </div>
                </div>
                <div style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: 'var(--bg-muted)', border: '1px solid var(--border-light)' }}>
                  <strong style={{ color: 'var(--text-primary)' }}>
                    2. Closed-Loop Faithfulness Verification
                  </strong>
                  <div style={{ marginTop: '2px' }}>
                    {lang === 'en'
                      ? 'Every numerical claim in AI analysis is automatically cross-checked against local DuckDB query results to prevent hallucinated numbers.'
                      : 'Setiap angka dalam laporan AI diverifikasi ulang secara otomatis terhadap hasil kueri DuckDB lokal untuk mencegah halusinasi angka.'}
                  </div>
                </div>
                <div style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: 'var(--bg-muted)', border: '1px solid var(--border-light)' }}>
                  <strong style={{ color: 'var(--text-primary)' }}>
                    3. Offline-First PWA (BI, SPSS Lab &amp; Power Query)
                  </strong>
                  <div style={{ marginTop: '2px' }}>
                    {lang === 'en'
                      ? 'Interactive BI Dashboards, Statistical Tests (t-test, ANOVA, Regression, Normality), and Data Prep pipelines continue running locally even without an internet connection.'
                      : 'Dashboard BI interaktif, Lab Statistik (Deskriptif, Normalitas, t-test, ANOVA, Regresi), dan pipeline Data Prep tetap berjalan 100% lokal walau perangkat offline.'}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', paddingTop: '6px', borderTop: '1px solid var(--border-light)' }}>
                <div style={{ display: 'flex', gap: '10px', fontSize: '12px' }}>
                  <a
                    href="/privacy.html"
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: '#2563eb', textDecoration: 'underline', fontWeight: 500 }}
                  >
                    {lang === 'en' ? 'Privacy Policy' : 'Kebijakan Privasi'}
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAboutModal(false);
                      setShowEvalModal(true);
                    }}
                    style={{ border: 'none', background: 'transparent', padding: 0, color: '#0d9488', textDecoration: 'underline', fontWeight: 500, fontSize: '12px', cursor: 'pointer' }}
                  >
                    {lang === 'en' ? 'Open System Audit' : 'Buka Audit Sistem'}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAboutModal(false)}
                  style={{
                    padding: '6px 14px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: '#2563eb',
                    color: '#ffffff',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {lang === 'en' ? 'Close' : 'Tutup'}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
