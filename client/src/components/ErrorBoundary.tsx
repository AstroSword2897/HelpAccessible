import React, { Component, type ErrorInfo, type ReactNode } from "react";

type Props = {
  children: ReactNode;
  /** Accessible label for the fallback region */
  fallbackTitle?: string;
  fallbackDescription?: string;
  /** Optional test hook */
  onError?: (error: Error, info: ErrorInfo) => void;
};

type State = { error: Error | null };

/**
 * Isolates render failures so a Learn/Play crash cannot blank Talk / crisis tiles.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    this.props.onError?.(error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div
          role="alert"
          className="flex h-full flex-col items-center justify-center gap-3 rounded-3xl border border-amber-200 bg-amber-50/80 p-8 text-center"
          data-testid="error-boundary-fallback"
        >
          <h2 className="text-xl font-semibold text-amber-950">
            {this.props.fallbackTitle ?? "Something went wrong"}
          </h2>
          <p className="max-w-md text-sm text-amber-900/90">
            {this.props.fallbackDescription ??
              "Ask a grown-up for help. You can still use Talk to send messages."}
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}
