import test from "node:test";
import assert from "node:assert/strict";
import { init } from "../node.js";
import { init as browser } from "../browser.js";

function fixture() {
  const events = [];
  const options = {
    key: "ttr_" + "a".repeat(43), captureFatal: false, autoBreadcrumbs: true,
    allowedRequestFields: ["route", "method", "status", "durationMs"],
    fetch: async (_, request) => {
      events.push(...JSON.parse(request.body).events);
      return new Response(null, { status: 202 });
    },
  };
  return { events, options };
}

test("Express isolates concurrent requests, retains templates and forwards errors exactly once", async () => {
  const { events, options } = fixture();
  const client = init(options);
  const handle = client.requestHandler();
  const fail = client.errorHandler();
  assert.equal(fail.length, 4);
  await Promise.all(["GET", "POST"].map(method => handle({
    method, url: "/private-id?secret=yes", headers: { cookie: "private-cookie" },
    body: "private-body", route: { path: "/:id" },
  }, { statusCode: 200 }, async () => {
    await Promise.resolve();
    client.addBreadcrumb("scope", method);
    const error = new Error(method);
    let next;
    fail(error, {}, {}, value => { next = value; });
    assert.equal(next, error);
    client.captureException(error);
  })));
  fail(Object.assign(new Error("ignored"), { status: 400 }), {}, {}, () => {});
  await client.close();
  assert.equal(events.length, 2);
  for (const event of events) {
    const method = event.exceptions[0].message;
    assert.equal(event.request.method, method);
    assert.equal(event.request.route, "/:id");
    assert.equal(event.request.status, 500);
    assert.ok(event.request.durationMs >= 0);
    assert.deepEqual(event.breadcrumbs.map(item => item.message), [method, method]);
    assert.doesNotMatch(JSON.stringify(event), /private-/);
  }
});

test("redacts cause chains, honors scope and project-side opt-in prerequisites", async () => {
  const { events, options } = fixture();
  const client = init({ ...options, allowedRequestFields: [], redact: text => text.replaceAll("private", "safe") });
  client.withScope({ tags: { parent: true }, request: { method: "POST" } }, () => {
    client.addBreadcrumb("sample", "private");
    client.captureException(new Error("private", { cause: new Error("private") }), { tags: { child: true } });
  });
  await client.close();
  assert.deepEqual(events[0].request, {});
  assert.deepEqual(events[0].tags, { parent: true, child: true });
  assert.deepEqual(events[0].exceptions.map(item => item.message), ["safe", "safe"]);
  assert.equal(events[0].breadcrumbs[0].message, "safe");
  const disabled = init({ ...options, sampleRate: 0 });
  assert.equal(disabled.captureMessage("skip"), undefined);
  await disabled.close();
  assert.equal(events.length, 1);
});

test("browser records metadata only and restores global handlers", async () => {
  const { events, options } = fixture();
  const warn = () => {};
  const fetch = async () => ({ status: 404 });
  const previous = globalThis.window;
  globalThis.window = Object.assign(new EventTarget(), { fetch, console: { warn } });
  try {
    const client = browser({ ...options, persistQueue: false });
    window.console.warn("private-argument");
    await window.fetch("/private-url");
    window.dispatchEvent(new Event("popstate"));
    const error = new Error("browser");
    window.dispatchEvent(Object.assign(new Event("error"), { error }));
    client.captureException(error);
    await client.close();
    assert.equal(events.length, 1);
    assert.deepEqual(events[0].breadcrumbs.map(item => item.message), ["warn", "404", "popstate"]);
    assert.equal(window.fetch, fetch);
    assert.equal(window.console.warn, warn);
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
});

test("startup reporting is opt-in and excludes user, request and device context", async () => {
  const calls = [];
  const options = {
    ...fixture().options, release: "app@abc", environment: "staging", build: "7",
    device: { name: "private" }, getUser: () => ({ id: "private" }),
    fetch: async (_, request) => {
      calls.push(JSON.parse(request.body));
      return new Response(null, { status: 202 });
    },
  };
  await init(options).close();
  await init({ ...options, reportStartup: true, release: undefined }).close();
  assert.equal(calls.length, 0);
  await init({ ...options, reportStartup: true }).close();
  assert.deepEqual(calls, [{ version: 1, runtime: {
    platform: "node", release: "app@abc", environment: "staging", build: "7",
  } }]);
});

test("native IDs survive rethrows and remain independent of external tags", async () => {
  const { events, options } = fixture();
  const client = init(options);
  const fail = client.errorHandler();
  const first = new Error("first");
  const nativeId = client.captureException(first);
  const response = { locals: {} };
  fail(first, {}, response, () => {});
  assert.ok(nativeId);
  assert.equal(response.locals.totonoEventId, nativeId);
  const externalId = "a".repeat(32);
  const second = { locals: {} };
  client.withScope({ tags: { errorId: externalId } }, () => fail(new Error("second"), {}, second, () => {}));
  const ignored = { locals: {} };
  fail(Object.assign(new Error("ignored"), { status: 400 }), {}, ignored, () => {});
  assert.equal(ignored.locals.totonoEventId, undefined);
  await client.close();
  assert.equal(events.length, 2);
  assert.equal(events[0].id, nativeId);
  assert.equal(events[1].id, second.locals.totonoEventId);
  assert.notEqual(events[1].id, externalId);
  assert.equal(events[1].tags.errorId, externalId);
});
