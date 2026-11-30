import assert from "node:assert/strict";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { createTriageServer } from "./server.mjs";

const server = createTriageServer();
let endpoint;

before(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  endpoint = new URL("/api/triage", `http://127.0.0.1:${server.address().port}`);
});

after(() => new Promise((resolve) => server.close(resolve)));

async function post(body, signal) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    signal,
  });
  return { code: response.status, data: await response.json() };
}

for (const [label, body] of [
  ["empty body", ""],
  ["malformed JSON", "{"],
  ["null body", "null"],
  ["absent text", "{}"],
  ["non-string text", '{"text":42}'],
  ["empty text", '{"text":""}'],
  ["whitespace text", JSON.stringify({ text: " \n\t " })],
]) {
  test(`rejects ${label}`, async () => {
    assert.deepEqual(await post(body), { code: 400, data: { status: "invalid_input" } });
  });
}

for (const [text, topic] of [
  ["  Когда доставка? ", "delivery"],
  ["Какая цена?", "pricing"],
  ["Хочу задать вопрос", "other"],
]) {
  test(`returns a usable ${topic} draft`, async () => {
    const { code, data } = await post(JSON.stringify({ text }));
    assert.equal(code, 200);
    assert.equal(data.status, "ready");
    assert.equal(data.topic, topic);
    assert.equal(typeof data.draft, "string");
    assert.ok(data.draft.trim());
  });
}

const manualReview = { code: 200, data: { status: "manual_review", topic: null, draft: null } };

for (const marker of ["[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
  test(`routes ${marker} to manual review`, async () => {
    assert.deepEqual(await post(JSON.stringify({ text: marker })), manualReview);
  });
}

test("returns manual review before the slow model finishes", async () => {
  // The simulator takes 1200 ms. Allow headroom above the service's 300 ms limit.
  const result = await post(JSON.stringify({ text: "[timeout]" }), AbortSignal.timeout(1000));
  assert.deepEqual(result, manualReview);
});
