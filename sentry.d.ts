import type { ErrorScope, ReportingOptions } from "./client.js";

export interface SentryBridgeOptions extends Omit<ReportingOptions, "key"> {
  key?: string | undefined;
  platform: "web" | "node";
  getUser?: () => ErrorScope["user"];
  redact?: (message: string) => string;
}

export function createSentryBridge(options: SentryBridgeOptions): {
  beforeSend<T>(event: T): T;
  flush(timeoutMs?: number): Promise<boolean>;
};
