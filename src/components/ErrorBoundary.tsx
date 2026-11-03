import { Component, type ErrorInfo, type ReactNode } from 'react'

/**
 * Last line of defence: if a page throws while rendering, show a way out instead of a blank
 * screen. Clearing the saved view settings (term, theme, chosen school) fixes the most likely
 * cause, a stale value left in browser storage by an older version.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Page failed to render', error, info.componentStack)
  }

  private resetView = () => {
    try {
      localStorage.removeItem('ce.prefs')
    } catch {
      /* storage blocked: a reload is still worth trying */
    }
    window.location.reload()
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="auth-page">
        <div className="auth-card">
          <div className="auth-form" role="alert">
            <h1>Something went wrong</h1>
            <p>This page could not be shown. Resetting your view settings (term, theme and chosen school) usually fixes it. Your account and saved rules are kept.</p>
            <p className="muted small">Details: {this.state.error.message}</p>
            <button type="button" className="btn primary block" onClick={this.resetView}>
              Reset view settings and reload
            </button>
            <button type="button" className="btn block" onClick={() => window.location.reload()}>
              Reload
            </button>
          </div>
        </div>
      </div>
    )
  }
}
