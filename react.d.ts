import { Component, type ReactNode } from "react";
export type FallbackRender = (props: { error: Error; eventId?: string; resetError: () => void }) => ReactNode;
export class ErrorBoundary extends Component<{
  client: { captureException(error: unknown): unknown };
  fallback?: ReactNode | FallbackRender;
  children?: ReactNode;
}> {}
