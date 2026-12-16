import type { ErrorScope, ReportingClient, ReportingOptions } from "./client.js";
export function init(options: ReportingOptions & { captureFatal?: boolean; autoBreadcrumbs?: boolean }): ReportingClient & {
  requestHandler(): (req: unknown, res: unknown, next: () => void) => void;
  errorHandler(): (error: unknown, req: unknown, res: unknown, next: (error: unknown) => void) => void;
  withScope<T>(scope: ErrorScope, callback: () => T): T;
};
