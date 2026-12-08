import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

function load(env) {
  const saved = { ...process.env };
  Object.assign(process.env, env);
  return import(`../src/trace.js?${Math.random()}`).finally(() => {
    for (const key of Object.keys(env)) delete process.env[key];
    Object.assign(process.env, saved);
  });
}

async function collector() {
  const received = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      received.push({ url: req.url, body: JSON.parse(body) });
      res.writeHead(200).end();
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return { url: `http://127.0.0.1:${port}`, received, close: () => server.close() };
}

test("disabled without an endpoint", async () => {
  const trace = await load({ CULVA_OTLP_ENDPOINT: "" });
  assert.equal(trace.tracingEnabled(), false);
  const end = trace.startMemorySpan("recall", {});
  end({ recordCount: 1 });
});

test("exports a semconv memory span with a remote parent", async () => {
  const sink = await collector();
  try {
    const trace = await load({ CULVA_OTLP_ENDPOINT: sink.url, CULVA_USER_PARTITION: "repo-abc" });
    const parent = "00-" + "1".repeat(32) + "-" + "2".repeat(16) + "-01";
    const end = trace.startMemorySpan("recall", {
      context: { traceparent: parent },
      query: "retry cap?",
    });
    end({ recordCount: 3 });
    await new Promise((resolve) => setTimeout(resolve, 900));

    assert.equal(sink.received.length, 1);
    assert.match(sink.received[0].url, /\/v1\/traces$/);
    const span = sink.received[0].body.resourceSpans[0].scopeSpans[0].spans[0];
    assert.equal(span.name, "search_memory");
    assert.equal(span.traceId, "1".repeat(32));
    assert.equal(span.parentSpanId, "2".repeat(16));
    assert.equal(span.kind, 3);
    const attrs = Object.fromEntries(span.attributes.map((a) => [a.key, Object.values(a.value)[0]]));
    assert.equal(attrs["gen_ai.operation.name"], "search_memory");
    assert.equal(attrs["gen_ai.provider.name"], "spm");
    assert.equal(attrs["gen_ai.memory.store.id"], "repo-abc");
    assert.equal(attrs["gen_ai.memory.record.count"], "3");
    assert.equal(attrs["gen_ai.memory.query.text"], undefined);
  } finally {
    sink.close();
  }
});

test("malformed traceparent starts a fresh trace", async () => {
  const sink = await collector();
  try {
    const trace = await load({ CULVA_OTLP_ENDPOINT: sink.url });
    const end = trace.startMemorySpan("delete", { context: { traceparent: "junk" } });
    end({ recordId: "src-1" });
    await new Promise((resolve) => setTimeout(resolve, 900));

    const span = sink.received[0].body.resourceSpans[0].scopeSpans[0].spans[0];
    assert.equal(span.name, "delete_memory");
    assert.equal(span.parentSpanId, undefined);
    assert.equal(span.traceId.length, 32);
  } finally {
    sink.close();
  }
});

test("content capture follows the standard env switch", async () => {
  const sink = await collector();
  try {
    const trace = await load({
      CULVA_OTLP_ENDPOINT: sink.url,
      OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT: "true",
    });
    trace.startMemorySpan("remember", { query: "a decision" })({});
    await new Promise((resolve) => setTimeout(resolve, 900));

    const span = sink.received[0].body.resourceSpans[0].scopeSpans[0].spans[0];
    const attrs = Object.fromEntries(span.attributes.map((a) => [a.key, Object.values(a.value)[0]]));
    assert.equal(attrs["gen_ai.memory.query.text"], "a decision");
  } finally {
    sink.close();
  }
});
