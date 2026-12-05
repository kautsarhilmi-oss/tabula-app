import React from 'react';

export function MermaidFallback(): React.ReactElement {
  return (
    <div
      style={{
        margin: '12px 0',
        padding: '20px',
        borderRadius: '8px',
        backgroundColor: 'var(--bg-muted)',
        border: '1px solid var(--border-light)',
        color: 'var(--text-muted)',
        fontSize: '12px',
        textAlign: 'center',
      }}
    >
      Memuat grafik...
    </div>
  );
}
