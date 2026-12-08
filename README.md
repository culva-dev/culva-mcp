# Culva MCP

Your agent forgets the repository every session. This fixes that: it recalls
what was decided here last time before it starts, and refuses to guess when
nothing supports the answer.

```bash
npx -y @spmos/spm-mcp@0.3.3 init
```

> **Names and hosts.** This repository is `0.4.0` and publishes as
> `@culva/culva-mcp`; npm does not have that name yet, so the command above
> installs the previous release, which reads `SPM_API_KEY` where `0.4.0` reads
> `CULVA_API_KEY`. The hosted service answers on `api.culva.dev` and
> `app.culva.dev` today; `culva.dev` is the canonical name and takes over once its
> DNS is live.

One command. It opens the key page, takes the key once, proves it with a real
call, and writes the client config (`--write`) or prints it. The default entry
runs this package as a local stdio shim; `--direct` writes the hosted
`streamableHttp` entry instead. Then paste
[the agent instructions](docs/agent-instructions.md) into `AGENTS.md`.

That is the whole first run. The next session in this repository starts with
the agent already knowing what this one decided.

## What the agent sees

`recall` answers with the stored line and a link to its source, or abstains
with a reason (`no_candidate`, `no_semantic_support`) instead of inventing
something plausible. `remember` saves a decision idempotently.

## Beyond memory

The hosted relay also exposes these tool groups:

- **Lessons:** list, propose, and review lessons.
- **Sessions:** commit sessions and distill lesson proposals.
- **Skills:** list, apply, create, and publish skills.
- **Teams:** list teams, create teams, and manage members and partitions.
- **Delegation:** mint a narrower key for a sub-agent.
- **Usage:** read account usage, agent presence, artifacts, and case timelines.

These tools need the matching key scopes. Their responses use the same JSON
shapes as the corresponding `/v2` endpoints.

Memory follows the repository: the checkout path or git remote is hashed into
a partition, so two sessions here share context and two different repositories
never mix. Nothing to configure.

Set `CULVA_OTLP_ENDPOINT` and each call also emits an OpenTelemetry GenAI memory
span (OTLP/HTTP). See [docs/tracing.md](docs/tracing.md).

## Install without `init`

Manual config, if you prefer:

```json
{
  "mcpServers": {
    "spm": {
      "type": "streamableHttp",
      "url": "https://api.culva.dev/mcp",
      "headers": { "Authorization": "Bearer culva_live_v1_YOUR_KEY" },
      "disabled": false,
      "autoApprove": []
    }
  }
}
```

Clients that can only run a command:

```json
{
  "mcpServers": {
    "spm": {
      "command": "npx",
      "args": ["-y", "@culva/culva-mcp"],
      "env": { "CULVA_API_KEY": "culva_live_v1_YOUR_KEY" }
    }
  }
}
```

Create the key at <https://app.culva.dev/api?utm_source=culva-mcp&utm_medium=readme>
with `memory:read` and `memory:write`; tick `memory:partition` too, otherwise
the server falls back to one shared partition and says so once on stderr.
`CULVA_USER_PARTITION` overrides the derived one, `CULVA_BASE_URL` points at
another deployment.

## Tools

| Tool | Scope | Notes |
|---|---|---|
| `remember` | `memory:write` | Idempotent via `idempotency_key`. |
| `recall` | `memory:read` | `depth`: `fast`, `auto`, `deep`. |
| `status` | `memory:read` | Whether saved sources are ready to recall. |
| `read` | `memory:read` | Original text for a ref, with truncation counts. |
| `delete` | `memory:delete` | Removes a source and everything derived from it. |

Aliases `add_memory`, `search_memory`, `delete_memory` take the same
arguments. Parameters, result shape and failure codes:
[docs/reference.md](docs/reference.md).

## Self-hosted

The same tools run offline against [Culva Lite](https://github.com/culva-dev/culva-lite):
Postgres with pgvector and a bundled embedding model, no account, no
telemetry. The stack serves `/mcp` on loopback and `bin/culva-local endpoint`
prints the URL and the bearer. Point `CULVA_BASE_URL` at it and use that bearer
as `CULVA_API_KEY`.

## Development

```bash
npm install
npm test                       # unit tests, no network
CULVA_API_KEY=culva_live_v1_... npm run smoke   # read-only, one real recall
```

## Data and isolation

The key, the tool arguments and the text you save; nothing else. Tenants are
fenced server-side, repositories by partition. See [SECURITY.md](SECURITY.md).

## License

MIT.
