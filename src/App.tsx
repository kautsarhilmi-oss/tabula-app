import React from 'react';
import { AppShell } from './features/AppShell';
import { ErrorBoundary } from './features/ErrorBoundary';
import { LanguageProvider } from './features/LanguageProvider';
import { SessionProvider } from './features/SessionProvider';

export function App(): React.ReactElement {
  return (
    <ErrorBoundary>
      <LanguageProvider>
        <SessionProvider>
          <AppShell />
        </SessionProvider>
      </LanguageProvider>
    </ErrorBoundary>
  );
}

export default App;
