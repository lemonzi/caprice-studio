import React from 'react';
import { JOURNAL_STORAGE_KEY } from '../engine/journal';
import { LLM_CONFIG_STORAGE_KEY, PROFILE_STORAGE_KEY } from '../engine/storage';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
    };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message =
      error instanceof Error
        ? error.message
        : typeof error === 'string'
          ? error
          : 'An unexpected rendering error occurred.';
    return {
      hasError: true,
      errorMessage: message,
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('[Caprice Studio] Uncaught render error:', error, info.componentStack);
  }

  private handleResetAndReload = (): void => {
    try {
      window.localStorage.removeItem(PROFILE_STORAGE_KEY);
      window.localStorage.removeItem(LLM_CONFIG_STORAGE_KEY);
      window.localStorage.removeItem(JOURNAL_STORAGE_KEY);
    } catch {
      // Ignore storage access errors in restricted modes
    }
    window.location.reload();
  };

  private handleReloadOnly = (): void => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        style={{
          minHeight: '100dvh',
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          backgroundColor: '#F2EDE2',
          color: '#1A1816',
          fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
        }}
      >
        <div
          style={{
            maxWidth: '460px',
            width: '100%',
            backgroundColor: '#FAF7F0',
            border: '1px solid rgba(26, 24, 22, 0.16)',
            borderRadius: '18px',
            padding: '28px 24px',
            boxShadow: '0 8px 24px rgba(26, 24, 22, 0.08)',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              fontFamily: "'Cormorant Garamond', Georgia, serif",
              fontSize: '26px',
              fontWeight: 600,
              marginBottom: '8px',
              color: '#1A1816',
            }}
          >
            Caprice Studio
          </div>
          <h1
            style={{
              fontSize: '17px',
              fontWeight: 600,
              margin: '0 0 8px',
              color: '#8C3B2B',
            }}
          >
            Something went wrong
          </h1>
          <p
            style={{
              fontSize: '13.5px',
              lineHeight: 1.55,
              margin: '0 0 18px',
              color: '#575148',
            }}
          >
            A saved preference or notation state caused an unexpected error while opening the stand.
            Resetting local studio state will restore a clean sheet without affecting your external backups.
          </p>
          {this.state.errorMessage && (
            <div
              style={{
                fontFamily: "'JetBrains Mono', ui-monospace, monospace",
                fontSize: '11.5px',
                backgroundColor: '#E9E2D3',
                color: '#575148',
                padding: '10px 12px',
                borderRadius: '10px',
                marginBottom: '20px',
                textAlign: 'left',
                wordBreak: 'break-word',
              }}
            >
              {this.state.errorMessage}
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <button
              type="button"
              onClick={this.handleResetAndReload}
              style={{
                minHeight: '44px',
                borderRadius: '12px',
                border: 'none',
                backgroundColor: '#8C3B2B',
                color: '#FAF7F0',
                fontSize: '14px',
                fontWeight: 600,
                padding: '10px 16px',
                cursor: 'pointer',
              }}
            >
              Reset Local State &amp; Reload
            </button>
            <button
              type="button"
              onClick={this.handleReloadOnly}
              style={{
                minHeight: '40px',
                borderRadius: '12px',
                border: '1px solid rgba(26, 24, 22, 0.2)',
                backgroundColor: 'transparent',
                color: '#1A1816',
                fontSize: '13px',
                fontWeight: 500,
                padding: '8px 16px',
                cursor: 'pointer',
              }}
            >
              Reload Page
            </button>
          </div>
        </div>
      </div>
    );
  }
}
