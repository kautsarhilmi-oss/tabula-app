import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  loadStoredLanguage,
  saveStoredLanguage,
  TRANSLATIONS,
  type AppLang,
  type TranslationDict,
} from '../core/i18n/translations';

interface LanguageContextValue {
  lang: AppLang;
  setLang: (lang: AppLang) => void;
  toggleLang: () => void;
  t: TranslationDict;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  const [lang, setLangState] = useState<AppLang>(() => loadStoredLanguage());

  const setLang = useCallback((next: AppLang) => {
    setLangState(next);
    saveStoredLanguage(next);
  }, []);

  const toggleLang = useCallback(() => {
    setLangState((prev) => {
      const next: AppLang = prev === 'id' ? 'en' : 'id';
      saveStoredLanguage(next);
      return next;
    });
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const value = useMemo<LanguageContextValue>(
    () => ({
      lang,
      setLang,
      toggleLang,
      t: TRANSLATIONS[lang],
    }),
    [lang, setLang, toggleLang]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    return {
      lang: 'id',
      setLang: () => {},
      toggleLang: () => {},
      t: TRANSLATIONS.id,
    };
  }
  return ctx;
}
