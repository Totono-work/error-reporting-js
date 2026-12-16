import { createClient } from "./client.js";

export function init(options) {
  // Preserve queued reports from clients already using the Totono collector.
  const storageKey = `totono:error-reporting:v1:https://totono.work:${options.key}`;
  const client = createClient({
    ...options,
    platform: "web",
    storage: options.persistQueue === false ? undefined : options.storage ?? {
      load: () => JSON.parse(window.localStorage.getItem(storageKey) ?? "[]"),
      save: queue => queue.length ? window.localStorage.setItem(storageKey, JSON.stringify(queue)) : window.localStorage.removeItem(storageKey),
    },
  });
  if (options.captureGlobalErrors !== false) {
    const onError = event => client.captureException(event.error ?? {
      name: "Error", message: event.message, stack: `at ${event.filename}:${event.lineno}:${event.colno}`,
    });
    const onRejection = event => client.captureException(event.reason);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    client.addCleanup(() => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    });
  }
  if (options.autoBreadcrumbs) {
    const navigation = event => client.addBreadcrumb("navigation", event.type);
    for (const type of ["popstate", "hashchange"]) {
      window.addEventListener(type, navigation);
      client.addCleanup(() => window.removeEventListener(type, navigation));
    }
    function wrap(target, key, makeWrapper) {
      const original = target?.[key];
      if (typeof original !== "function") return;
      const wrapped = makeWrapper(original);
      try { target[key] = wrapped; } catch { return; }
      client.addCleanup(() => {
        if (target[key] === wrapped) target[key] = original;
      });
    }
    for (const key of ["pushState", "replaceState"]) {
      wrap(window.history, key, original => function (...args) {
        const result = original.apply(this, args);
        client.addBreadcrumb("navigation", key);
        return result;
      });
    }
    for (const key of ["warn", "error"]) {
      wrap(window.console, key, original => function (...args) {
        client.addBreadcrumb("console", key);
        return original.apply(this, args);
      });
    }
    wrap(window, "fetch", original => async function (...args) {
      try {
        const response = await original.apply(this, args);
        client.addBreadcrumb("fetch", String(response.status));
        return response;
      } catch (error) {
        client.addBreadcrumb("fetch", "failed");
        throw error;
      }
    });
    wrap(window.XMLHttpRequest?.prototype, "send", original => function (...args) {
      this.addEventListener("loadend", () => client.addBreadcrumb("xhr", String(this.status)), { once: true });
      return original.apply(this, args);
    });
  }
  return client;
}
