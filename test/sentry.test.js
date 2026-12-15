import test from "node:test";
import assert from "node:assert/strict";
import { createSentryBridge } from "@totono/error-reporting/sentry";

const key = "ttr_" + "a".repeat(43);

for (const platform of ["web", "node"]) {
  test(`Sentry bridge mirrors ${platform} diagnostics and leaves the original intact`, async () => {
    const sent = [];
    let user = { name: "Example", email: "example@example.org" };
    const bridge = createSentryBridge({
      key, platform, environment: "staging", release: "1",
      allowIdentifiableUser: true, getUser: () => user,
      redact: text => text.replace("private-code", "[redacted]"),
      fetch: async (_, request) => {
        sent.push(...JSON.parse(request.body).events);
        return new Response(null, { status: 202 });
      },
    });
    const event = {
      event_id: "abc", level: "warning", user: { id: "private-id" },
      request: { body: "private-request" }, breadcrumbs: [{ message: "private-log" }],
      exception: { values: [{ type: "RangeError", value: "private-code", stacktrace: { frames: [
        { filename: "/outer.js", lineno: 1 },
        { filename: "/main.js?private-query", lineno: 2, colno: 3, function: "check" },
      ] } }] },
    };
    const original = structuredClone(event);
    assert.equal(bridge.beforeSend(event), event);
    assert.deepEqual(event, original);
    user = undefined;
    bridge.beforeSend({ message: "Signed out" });
    assert.equal(await bridge.flush(), true);
    assert.equal(sent.length, 2);
    assert.equal(sent[0].platform, platform);
    assert.equal(sent[0].severity, "warning");
    assert.equal(sent[0].tags.sentry_event_id, "abc");
    assert.equal(sent[0].user.email, "example@example.org");
    assert.equal(sent[1].user, undefined);
    assert.equal(sent[1].exceptions[0].message, "Signed out");
    assert.deepEqual(sent[0].exceptions[0].frames.map(frame => frame.file), ["/main.js", "/outer.js"]);
    assert.doesNotMatch(JSON.stringify(sent), /private-/);
  });
}

test("missing keys and failed redaction never affect Sentry delivery", async () => {
  let calls = 0;
  for (const options of [{}, { key: "invalid" }, { key, redact() { throw new Error(); } }]) {
    const bridge = createSentryBridge({ platform: "node", ...options, fetch: async () => { calls++; } });
    const event = { message: "example" };
    assert.equal(bridge.beforeSend(event), event);
    await bridge.flush();
  }
  assert.equal(calls, 0);
});
