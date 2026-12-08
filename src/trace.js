// Minimal OTLP/HTTP tracer for memory operations.
//
// OpenTelemetry GenAI semantic conventions define `gen_ai.memory.client`
// spans; the span NAME is the operation and attributes are fully qualified.
// We hand-roll the envelope instead of pulling the SDK: the shim must stay
// small, and only three operations are traced.
//
// Enabled only when CULVA_OTLP_ENDPOINT is set. Exports are bounded and
// best-effort: a dead collector never fails a tool call or blocks exit.

import { randomBytes } from "node:crypto";

const OPERATIONS = {
  recall: "search_memory",
  remember: "upsert_memory",
  delete: "delete_memory",
  forget: "delete_memory",
};
const QUEUE_LIMIT = 500;
const FLUSH_TIMEOUT_MS = 2_000;
const EXPORT_TIMEOUT_MS = 3_000;

const ENDPOINT = (process.env.CULVA_OTLP_ENDPOINT || "").trim();
const HEADERS = Object.fromEntries(
  (process.env.CULVA_OTLP_HEADERS || "")
    .split(",")
    .map((pair) => pair.split("=", 2).map((part) => part.trim()))
    .filter(([name, value]) => name && value),
);
const CAPTURE_CONTENT = /^(1|true)$/i.test(
  process.env.OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT || "",
);
const PARTITION = (process.env.CULVA_USER_PARTITION || process.env.CULVA_OTLP_STORE_ID || "").trim();

const queue = [];
let flushing = null;
let installed = false;

function hex(bytes) {
  return randomBytes(bytes).toString("hex");
}

function traceUrl() {
  if (!ENDPOINT) return "";
  return /\/v1\/traces$/.test(ENDPOINT) ? ENDPOINT : `${ENDPOINT.replace(/\/$/, "")}/v1/traces`;
}

// W3C traceparent: 00-<32 hex trace>-<16 hex parent>-<flags>. Anything else
// is ignored rather than guessed at.
export function parseTraceparent(value) {
  if (typeof value !== "string") return null;
  const match = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/i.exec(value.trim());
  if (!match) return null;
  if (/^0+$/.test(match[1]) || /^0+$/.test(match[2])) return null;
  return { traceId: match[1].toLowerCase(), parentSpanId: match[2].toLowerCase(), sampled: (parseInt(match[3], 16) & 1) === 1 };
}

function attributes(entry) {
  const attrs = [
    { key: "gen_ai.operation.name", value: { stringValue: entry.operation } },
    { key: "gen_ai.provider.name", value: { stringValue: "spm" } },
    { key: "gen_ai.memory.client", value: { boolValue: true } },
  ];
  const store = entry.storeId || PARTITION;
  if (store) attrs.push({ key: "gen_ai.memory.store.id", value: { stringValue: store } });
  if (entry.recordId) attrs.push({ key: "gen_ai.memory.record.id", value: { stringValue: entry.recordId } });
  if (Number.isInteger(entry.recordCount)) {
    attrs.push({ key: "gen_ai.memory.record.count", value: { intValue: String(entry.recordCount) } });
  }
  if (CAPTURE_CONTENT && entry.query) {
    attrs.push({ key: "gen_ai.memory.query.text", value: { stringValue: entry.query.slice(0, 2000) } });
  }
  if (entry.error) attrs.push({ key: "error.type", value: { stringValue: entry.error.slice(0, 200) } });
  return attrs;
}

function spanJson(entry) {
  const endNs = BigInt(Date.now()) * 1_000_000n;
  const startNs = endNs - BigInt(Math.max(0, entry.durationMs)) * 1_000_000n;
  return {
    traceId: entry.traceId,
    spanId: entry.spanId,
    parentSpanId: entry.parentSpanId || undefined,
    name: entry.operation,
    kind: 3, // CLIENT
    startTimeUnixNano: String(startNs),
    endTimeUnixNano: String(endNs),
    attributes: attributes(entry),
    status: entry.error ? { code: 2, message: entry.error.slice(0, 200) } : { code: 1 },
  };
}

function resource() {
  return {
    attributes: [
      { key: "service.name", value: { stringValue: "culva-mcp" } },
      { key: "service.version", value: { stringValue: process.env.CULVA_MCP_VERSION || "0" } },
    ],
  };
}

async function flushOnce() {
  if (queue.length === 0) return;
  const batch = queue.splice(0, queue.length);
  const body = JSON.stringify({
    resourceSpans: [{ resource: resource(), scopeSpans: [{ scope: { name: "culva-mcp" }, spans: batch.map(spanJson) }] }],
  });
  try {
    await fetch(traceUrl(), {
      method: "POST",
      headers: { "content-type": "application/json", ...HEADERS },
      body,
      signal: AbortSignal.timeout(EXPORT_TIMEOUT_MS),
    });
  } catch {
    // Drop: spans are diagnostic, not transactional.
  }
}

function scheduleFlush() {
  if (flushing) return;
  flushing = setTimeout(async () => {
    flushing = null;
    await flushOnce();
    if (queue.length) scheduleFlush();
  }, 250);
  flushing.unref?.();
}

function installExitHooks() {
  if (installed) return;
  installed = true;
  const drain = () => {
    if (queue.length === 0) return;
    const done = flushOnce();
    // beforeExit listeners cannot be async-awaited by Node; keep a hard cap.
    setTimeout(() => process.exit(0), FLUSH_TIMEOUT_MS).unref?.();
    void done;
  };
  process.on("beforeExit", drain);
  process.on("SIGTERM", () => {
    drain();
    setTimeout(() => process.exit(0), FLUSH_TIMEOUT_MS).unref?.();
  });
}

export function tracingEnabled() {
  return Boolean(traceUrl());
}

/**
 * Start a memory span. Returns a function to end it with the call outcome.
 * `context` is the request `_meta` (or undefined); its traceparent, when
 * present, becomes the remote parent instead of a fresh trace.
 */
export function startMemorySpan(tool, { context, storeId, query } = {}) {
  const operation = OPERATIONS[tool];
  if (!operation || !tracingEnabled()) return () => {};
  const remote = parseTraceparent(context?.traceparent);
  const span = {
    operation,
    traceId: remote?.traceId || hex(16),
    spanId: hex(8),
    parentSpanId: remote?.parentSpanId || "",
    storeId,
    query,
    recordId: "",
    recordCount: undefined,
    error: "",
    startedAt: Date.now(),
  };
  installExitHooks();
  return (outcome = {}) => {
    if (outcome.recordId) span.recordId = String(outcome.recordId);
    if (Number.isInteger(outcome.recordCount)) span.recordCount = outcome.recordCount;
    if (outcome.error) span.error = String(outcome.error);
    span.durationMs = Date.now() - span.startedAt;
    if (queue.length >= QUEUE_LIMIT) queue.shift();
    queue.push(span);
    scheduleFlush();
  };
}

export function _reset() {
  queue.length = 0;
}
