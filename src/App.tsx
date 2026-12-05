import React from 'react';
import { AppShell } from './features/AppShell';
import { SessionProvider } from './features/SessionProvider';

export function App(): React.ReactElement {
  return (
    <SessionProvider>
      <AppShell />
    </SessionProvider>
  );
}

export default App;
