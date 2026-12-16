import { Component } from "react";

export class ErrorBoundary extends Component {
  state = { failed: false, error: undefined, eventId: undefined };

  static getDerivedStateFromError(error) {
    return { failed: true, error, eventId: undefined };
  }

  componentDidCatch(error) {
    const eventId = this.props.client.captureException(error);
    if (typeof eventId === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(eventId)) {
      this.setState({ eventId });
    }
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const fallback = this.props.fallback;
    return typeof fallback === "function" ? fallback({
      error: this.state.error instanceof Error ? this.state.error : new Error(String(this.state.error)),
      eventId: this.state.eventId,
      resetError: () => this.setState({ failed: false, error: undefined, eventId: undefined }),
    }) : fallback ?? null;
  }
}
