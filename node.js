import { channel } from "node:diagnostics_channel";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { createClient } from "./client.js";

export function init(options) {
  const context = new AsyncLocalStorage();
  function scope() {
    const current = context.getStore();
    if (!current?.http) return current;
    const { req, res, start } = current.http;
    return {
      ...current,
      request: {
        method: req.method,
        route: typeof req.route?.path === "string" ? req.route.path : undefined,
        durationMs: Date.now() - start,
        status: res.headersSent || res.statusCode >= 400 ? res.statusCode : undefined,
        requestId: typeof req.id === "string" && /^[a-f0-9-]{16,64}$/i.test(req.id) ? req.id : undefined,
        ...current.request,
      },
    };
  }
  const client = createClient({ ...options, platform: "node", scope, randomUUID,
    outsideScope: callback => context.exit(callback) });
  if (options.autoBreadcrumbs) {
    for (const level of ["warn", "error"]) {
      const events = channel("console." + level);
      const observe = () => {
        if (context.getStore()) client.addBreadcrumb("console", level);
      };
      events.subscribe(observe);
      client.addCleanup(() => events.unsubscribe(observe));
    }
    for (const name of ["undici:request:headers", "http.client.response.finish"]) {
      const events = channel(name);
      const observe = ({ request, response }) => {
        if (!context.getStore() || !request || !response) return;
        client.addBreadcrumb("http", `${request.method} ${response.statusCode}`);
      };
      events.subscribe(observe);
      client.addCleanup(() => events.unsubscribe(observe));
    }
  }
  if (options.captureFatal !== false) {
    const onFatal = error => {
      client.captureException(error, { severity: "fatal" });
      void client.flush(250);
    };
    // The monitor observes exceptions without changing Node's exit behavior.
    process.on("uncaughtExceptionMonitor", onFatal);
    client.addCleanup(() => process.off("uncaughtExceptionMonitor", onFatal));
  }
  return Object.assign(client, {
    requestHandler() {
      return (req, res, next) => context.run({ http: { req, res, start: Date.now() }, breadcrumbs: [] }, () => {
        if (options.autoBreadcrumbs) client.addBreadcrumb("request", req.method);
        next();
      });
    },
    errorHandler() {
      return (error, req, res, next) => {
        try {
          const status = Number(error?.status ?? error?.statusCode ?? (res.statusCode >= 400 ? res.statusCode : 500));
          if (status >= 500) {
            const eventId = client.captureException(error, { request: { status } });
            if (eventId && res.locals) res.locals.totonoEventId = eventId;
          }
        } catch {
          // A malformed error must not disrupt the application's error handler.
        }
        next(error);
      };
    },
    withScope(scope, callback) {
      const parent = context.getStore();
      return context.run({ ...parent, ...scope, breadcrumbs: parent?.breadcrumbs.slice() ?? [],
        request: { ...parent?.request, ...scope.request }, tags: { ...parent?.tags, ...scope.tags } }, callback);
    },
  });
}
