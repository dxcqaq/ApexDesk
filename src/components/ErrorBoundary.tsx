import { Component, type ErrorInfo, type ReactNode } from 'react';

export interface ErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string;
  fallbackTitle?: string;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: null,
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || '发生了未知渲染异常。',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ApexDesk ErrorBoundary]', error, info.componentStack);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: null });
    }
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, errorMessage: null });
    this.props.onReset?.();
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="error-boundary-card" role="alert">
          <h2 className="error-boundary-title">
            {this.props.fallbackTitle ?? '界面渲染遇到意外错误'}
          </h2>
          <p className="hint-text">
            当前视图已隔离保护，您的本地配置与历史快照未受影响。点击下方按钮重新加载该视图。
          </p>
          {this.state.errorMessage && (
            <p className="error-boundary-detail">{this.state.errorMessage}</p>
          )}
          <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-primary" onClick={this.handleReset}>
              重试
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
