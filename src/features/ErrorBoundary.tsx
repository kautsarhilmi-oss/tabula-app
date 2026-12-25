import React from 'react';

export interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallbackTitle?: string;
  compact?: boolean;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const msg = error instanceof Error ? error.message : String(error);
    return { hasError: true, errorMessage: msg };
  }

  handleReset = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  override render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isOutOfMemory = /memory|oom|allocation|arraybuffer/i.test(
      this.state.errorMessage
    );
    const title =
      this.props.fallbackTitle ??
      (isOutOfMemory
        ? 'Memori Browser Hampir Penuh'
        : 'Komponen Mengalami Gangguan Tampilan');

    if (this.props.compact) {
      return (
        <div
          role="alert"
          style={{
            margin: '10px 0',
            padding: '10px 14px',
            borderRadius: '8px',
            border: '1px solid var(--badge-amber-border, #f59e0b)',
            backgroundColor: 'var(--badge-amber-bg, #fffbeb)',
            color: 'var(--badge-amber-text, #b45309)',
            fontSize: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            flexWrap: 'wrap',
          }}
        >
          <span>
            <strong>{title}:</strong>{' '}
            {this.state.errorMessage.slice(0, 160) || 'Gagal memuat komponen visual.'}
          </span>
          <button
            type="button"
            onClick={this.handleReset}
            style={{
              padding: '4px 10px',
              borderRadius: '6px',
              border: '1px solid currentColor',
              background: 'transparent',
              color: 'inherit',
              fontSize: '11.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Coba Muat Ulang
          </button>
        </div>
      );
    }

    return (
      <div
        role="alert"
        style={{
          height: '100dvh',
          width: '100vw',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          backgroundColor: 'var(--bg-app, #f8fafc)',
          color: 'var(--text-primary, #0f172a)',
        }}
      >
        <div
          style={{
            maxWidth: '480px',
            width: '100%',
            padding: '24px',
            borderRadius: '12px',
            backgroundColor: 'var(--bg-card, #ffffff)',
            border: '1px solid var(--border-strong, #cbd5e1)',
            boxShadow: '0 10px 25px rgba(15, 23, 42, 0.08)',
          }}
        >
          <div
            style={{
              fontSize: '16px',
              fontWeight: 700,
              marginBottom: '8px',
            }}
          >
            {title}
          </div>
          <p
            style={{
              fontSize: '13px',
              color: 'var(--text-secondary, #334155)',
              lineHeight: 1.55,
              margin: '0 0 14px 0',
            }}
          >
            {isOutOfMemory
              ? 'Berkas yang dibuka melebihi sisa kapasitas RAM tab browser saat ini. Tutup tab lain yang berat atau gunakan format Parquet/CSV terfilter, lalu coba lagi.'
              : 'Terjadi kesalahan tak terduga pada antarmuka, namun tidak ada data Anda yang dikirim keluar perangkat.'}
          </p>
          {this.state.errorMessage && (
            <pre
              style={{
                padding: '8px 10px',
                borderRadius: '6px',
                backgroundColor: 'var(--bg-muted, #f1f5f9)',
                color: 'var(--text-muted, #64748b)',
                fontSize: '11.5px',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                margin: '0 0 16px 0',
              }}
            >
              {this.state.errorMessage.slice(0, 240)}
            </pre>
          )}
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={this.handleReset}
              style={{
                padding: '7px 14px',
                borderRadius: '6px',
                border: '1px solid #2563eb',
                backgroundColor: '#2563eb',
                color: '#ffffff',
                fontSize: '12.5px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Pulihkan Tampilan
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                padding: '7px 14px',
                borderRadius: '6px',
                border: '1px solid var(--border-strong, #cbd5e1)',
                backgroundColor: 'var(--bg-card, #ffffff)',
                color: 'var(--text-secondary, #334155)',
                fontSize: '12.5px',
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              Muat Ulang Halaman
            </button>
          </div>
        </div>
      </div>
    );
  }
}
