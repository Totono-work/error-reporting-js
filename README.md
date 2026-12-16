# Totono Error Reporting for JavaScript

Install this SDK from the npm registry.

```sh
npm install @totono/error-reporting
```

Initialize the browser entry point once during client startup.

```js
import { init } from "@totono/error-reporting/browser";
const reporting = init({
  key: PUBLIC_INGESTION_KEY,
  release: BUILD_VERSION,
  environment: "production",
});
```

For a backend, use `@totono/error-reporting/node`. Use `withScope({ tags, user, request }, callback)` for request-local context. Capture handled errors with `captureException(error)`, and use `flush(timeoutMs)` before an orderly shutdown. Node fatal reporting is best effort. It preserves normal process exit behavior.

The React entry point exports `ErrorBoundary` with `client` and `fallback` props. The Next.js entry point exports `nextRequestError(client)` for the instrumentation hook.

The SDK sends reports to Totono automatically. The project key is public and write-only. You can embed it in your app. Configure the browser origin in the project. Explicitly enable identifiable user context and allowlisted request fields both in the SDK and the project before sending them. Send only diagnostic data you are authorized to collect.

## Native capture in version 1.1.0

Initialize a single client per application. Use captureException for handled errors and captureMessage for diagnostic messages. Totono suppresses repeated captures of the same error object per client.

```js
import { init } from "@totono/error-reporting/node";

const reporter = init({
  key: process.env.TOTONO_ERROR_KEY,
  allowedRequestFields: ["method", "route", "status", "durationMs", "requestId"],
  autoBreadcrumbs: true,
});
app.use(reporter.requestHandler());
// Register Express routes here.
app.use(reporter.errorHandler()); // before your final error middleware
```

Only the matched route template is collected. Express may supply a router-relative template. No raw URL, query, headers or body are read. Status and duration describe the moment of capture. An inferred error status defaults to 500. The error handler reports server errors and passes the original error along. Automatic Node HTTP breadcrumbs record method and status in the current scope. Nested scopes inherit a copy of the parent breadcrumbs.

Browser autoBreadcrumbs records navigation kinds, console levels and fetch/XHR outcomes without arguments or URLs. Initialize once and call close() to remove listeners. Set persistQueue to false for memory-only buffering. React ErrorBoundary accepts a client with captureException and an optional fallback function receiving { error, resetError }.

Use getUser for dynamic identity, redact for exception text and breadcrumb messages, shouldSend for event filtering, and sampleRate from 0 to 1 (default 1). Keep tags and custom request fields free of private data.

## Upload source maps for symbolication

Generate source maps for the bundles you deploy. Keep the `.map` files out of your public assets and upload them from CI using the project's artifact key as the `TOTONO_ERROR_ARTIFACT_KEY` secret.

```sh
npx totono-error-artifact source_map dist/app.js.map web "$RELEASE" "" /assets/app.js
```

Upload one map per bundle or chunk. Use `web` for browser bundles and `node` for server bundles. Pass the same `release` and `build` values used to initialize the SDK. Pass `""` for `build` if you omit it in the SDK. Reports without a release use `unknown`.

Use the generated JavaScript file's path as it appears in the reported stack frame. For example, use `/assets/app.js` for `https://example.com/assets/app.js`.

### Automate uploads in CI

Set `RELEASE` in your build job and use its value for `BUILD_VERSION` when you initialize the SDK. If you also set the SDK's `build` option, expose that same value as `TOTONO_ERROR_BUILD`. Make `TOTONO_ERROR_ARTIFACT_KEY` available to the upload step as a CI secret.

Run this Bash step from the application directory after `npm ci` and the production build, before publishing the assets. This example assumes the build writes maps to `dist/assets` and serves the matching bundles under `/assets/`.

```bash
set -euo pipefail
shopt -s nullglob
: "${RELEASE:?Set RELEASE to the value used by the SDK}"

maps=(dist/assets/*.js.map)
if [[ -z ${maps[0]:-} ]]; then
  echo "No source maps found in dist/assets" >&2
  exit 1
fi

for map in "${maps[@]}"; do
  bundle=${map#dist}
  ./node_modules/.bin/totono-error-artifact source_map \
    "$map" web "$RELEASE" "${TOTONO_ERROR_BUILD:-}" "${bundle%.map}"
done
```

Adjust the glob and bundle paths to match your build output and reported stack frames. If you also build server bundles, run a separate upload step with `node` and the paths from server stack frames. Publish the generated JavaScript without the `.map` files.

## Optional startup reporting

Set `reportStartup: true` alongside a known `release` in the browser or Node initializer to let Totono discover versions before the first error. This sends a single best-effort observation per initialization using the existing ingestion key. It contains only platform, release, build and environment. It creates no issue and cannot confirm a rollout. Leave the option off for builds where startup traffic is undesirable.

## Sharing a Totono error ID

`captureException` and `captureMessage` return the native event UUID when queued. Repeating a capture of the same error object returns its original UUID without queuing a duplicate. A skipped capture returns `undefined`. A UUID alone does not confirm delivery.

Express error middleware exposes the UUID in `res.locals.totonoEventId` for captured server errors. React fallback functions receive an optional `eventId` after capture. Show the UUID to support staff or paste it into Issues search. An optional `tags.errorId` is a separate application reference and never replaces the UUID.
