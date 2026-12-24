import { Component, type ReactNode } from 'react';
import { reportError } from '../services/crash';

/** When a screen breaks, says so and offers a reload, instead of leaving a white page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    reportError(error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="auth">
        <div className="panel">
          <img src="/logo.svg" alt="" className="auth-logo" />
          <h2>الصفحة ما فتحتش</h2>
          <p className="muted">اتأكد من الإنترنت وحاول تاني. بياناتك محفوظة.</p>
          <button type="button" className="primary" onClick={() => location.reload()}>
            حاول تاني
          </button>
        </div>
      </div>
    );
  }
}
