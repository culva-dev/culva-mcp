# Changelog

## 0.4.0 — rename to Culva

- Package and binary renamed `@spmos/spm-mcp` → `@culva/culva-mcp`,
  `spm-mcp` → `culva-mcp`; hosted endpoints move to `api.culva.dev` /
  `app.culva.dev` and keys to the `culva_live_v1_` prefix.
- Environment variables move from `SPM_*` to `CULVA_*`; `init` refuses old
  `spm_live_v1_` keys and prints the new variable names.
- The server entry written into client configs stays `spm` so an existing
  install is replaced, not duplicated.

## 0.3.1 — 2026-12-04

- Relay the new lesson, session, skill, team, artifact, delegation and usage tools.
- Inject the repository partition into those tools like remember/recall.

## 0.3.0 — memory spans, shim by default

- `init` installs the stdio shim by default; `--direct` keeps the old
  `streamableHttp` entry for clients that cannot run a command. The shim is the
  only transport that can emit tracing.
- OpenTelemetry GenAI memory spans: `search_memory`, `upsert_memory`,
  `delete_memory` with `gen_ai.operation.name`, `gen_ai.provider.name` and
  `gen_ai.memory.store.id`; `record.count` on recall, `record.id` on delete.
- `CULVA_OTLP_ENDPOINT` (plus `CULVA_OTLP_HEADERS`) exports OTLP/HTTP JSON. Bounded
  queue, drop-oldest, 2 s exit flush; a dead collector never fails a call.
- Content stays off unless `OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT` is set.
- A W3C `traceparent` in the request `_meta` becomes the parent span; malformed
  values start a fresh trace. Clients that do not send `_meta` still get spans,
  just not a joined trace.

## 0.2.0 — first run, not a tool list

- `init`: one command from no key to installed — opens the tagged key page,
  takes the key once, verifies it with a real call, writes the client config.
- Memory follows the repository. The checkout path or git remote is hashed into
  a partition, so `user_partition` is no longer something to learn.
- A key without `memory:partition` no longer fails outright: one retry without
  the partition, logged once.
- The client header now carries the shim version and repository, which is what
  the "second session in the same repository" metric counts.
- Docs split: first screen is the first run, tool tables moved to
  `docs/reference.md`, agent instructions to `docs/agent-instructions.md`.

## 0.1.0 — initial

Hosted-first relay, stdio fallback, smoke test, provenance publishing.
