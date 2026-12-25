import React from 'react';
import { AppShell } from './features/AppShell';
import { ErrorBoundary } from './features/ErrorBoundary';
import { SessionProvider } from './features/SessionProvider';

export function App(): React.ReactElement {
  return (
    <ErrorBoundary>
      <SessionProvider>
        <AppShell />
      </SessionProvider>
    </ErrorBoundary>
  );
}

export default App;
