import { Component } from 'react';
import type { ReactNode } from 'react';
import SakugaButton from './SakugaButton';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: any) {
    console.error('ErrorBoundary caught:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div style={{
          padding: 20,
          textAlign: 'center',
          color: 'var(--text-muted)',
        }}>
          <h3 style={{ color: '#ef4444', marginBottom: 8 }}>Something went wrong</h3>
          <p style={{ fontSize: 14, marginBottom: 16 }}>
            {this.state.error?.message || 'An unexpected error occurred'}
          </p>
          <SakugaButton
            ariaLabel="Muat ulang halaman"
            onClick={() => {
              this.setState({ hasError: false, error: null });
              window.location.reload();
            }}
          >            Reload Page</SakugaButton>
        </div>
      );
    }

    return this.props.children;
  }
}
