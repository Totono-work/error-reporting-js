import { createClient } from "./client.js";

// Sentry stores the most recent frame last. Keep only source locations
// and names, excluding URL parameters, source context and local variables.
function stack(frames = []) {
  return frames.slice(-100).reverse().flatMap(frame => {
    const file = frame.filename?.split(/[?#]/, 1)[0];
    if (!file || !frame.lineno) return [];
    const location = `${file}:${frame.lineno}:${frame.colno ?? 0}`;
    return [frame.function ? `at ${frame.function} (${location})` : `at ${location}`];
  }).join("\n");
}

export function createSentryBridge({ key, getUser, redact = text => text, ...options }) {
  // Sentry owns capture. This client never installs global error handlers.
  let client;
  if (key) {
    try {
      client = createClient({ ...options, key });
    } catch {
      // Invalid configuration must not interrupt application startup.
    }
  }

  function beforeSend(event) {
    if (!client || !event) return event;
    try {
      const exception = event.exception?.values?.at(-1);
      if (!exception && !event.message) return event;
      const scope = {
        user: getUser?.(),
        severity: ["fatal", "warning", "info"].includes(event.level) ? event.level : "error",
        tags: event.event_id ? { sentry_event_id: event.event_id } : undefined,
      };
      if (exception) {
        client.captureException({
          name: exception.type || "Error",
          message: redact(exception.value || event.message || exception.type || "Error"),
          stack: stack(exception.stacktrace?.frames),
        }, scope);
      } else {
        client.captureMessage(redact(event.message), scope);
      }
    } catch {
      // Never change Sentry delivery, even if a callback throws.
    }
    return event;
  }

  async function flush(timeoutMs = 1500) {
    try {
      return client ? await client.flush(timeoutMs) : true;
    } catch {
      return false;
    }
  }

  return { beforeSend, flush };
}
