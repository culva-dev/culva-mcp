# Tracing

The shim emits OpenTelemetry GenAI **memory** spans and exports OTLP/HTTP JSON.
Off by default; set `CULVA_OTLP_ENDPOINT` to turn it on.

| Variable | Meaning |
|---|---|
| `CULVA_OTLP_ENDPOINT` | Collector base URL or the full `/v1/traces` URL |
| `CULVA_OTLP_HEADERS` | `k=v,k2=v2`, passed through to the exporter |
| `OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT` | `1`/`true` also sends the query text |

Spans: `search_memory` (recall), `upsert_memory` (remember), `delete_memory`
(delete). Attributes are the GenAI conventions — `gen_ai.operation.name`,
`gen_ai.provider.name=spm`, `gen_ai.memory.store.id` (the partition),
`gen_ai.memory.record.count` on recall, `gen_ai.memory.record.id` on delete.
The convention is still Development; names may move.

Exports are best-effort: a 500-span bounded queue drops oldest, exit flushes
for at most 2 s, and any exporter failure is swallowed.

## Joined traces

If the client puts a W3C `traceparent` in `request.params._meta`, it becomes
the parent span and the call joins the client's trace. Malformed values are
ignored and a fresh trace starts.

Today the common hosts do **not** send `_meta`: Claude Code and Cursor produce
an isolated trace per call. Joined traces need a client or agent SDK that
injects the context; instrumenting one is the missing half.

## Endpoints

The three formats differ; these are the shapes that work with standard OTLP
exporters.

**Langfuse** — full URL, Basic auth of `public:secret`:

```bash
CULVA_OTLP_ENDPOINT=https://cloud.langfuse.com/api/public/otel/v1/traces
CULVA_OTLP_HEADERS=authorization=Basic <base64(public:secret)>,x-langfuse-ingestion-version=4
```

**LangSmith** — base URL ending at `/otel` (the exporter appends `/v1/traces`):

```bash
CULVA_OTLP_ENDPOINT=https://api.smith.langchain.com/otel
CULVA_OTLP_HEADERS=x-api-key=<key>
```

**Braintrust** — full URL, Bearer:

```bash
CULVA_OTLP_ENDPOINT=https://api.braintrust.dev/otel/v1/traces
CULVA_OTLP_HEADERS=authorization=Bearer <key>
```
