import { Component } from "react";

export class ErrorBoundary extends Component {
  state = { failed: false, error: undefined };

  static getDerivedStateFromError(error) {
    return { failed: true, error };
  }

  componentDidCatch(error) {
    this.props.client.captureException(error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const fallback = this.props.fallback;
    return typeof fallback === "function" ? fallback({
      error: this.state.error instanceof Error ? this.state.error : new Error(String(this.state.error)),
      resetError: () => this.setState({ failed: false, error: undefined }),
    }) : fallback ?? null;
  }
}
