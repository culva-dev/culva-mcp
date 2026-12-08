# Listing copy

Reusable blurbs for directories. Keep them factual; no claim that has not been
run.

## Short (≤ 200 chars)

Evidence-gated memory for MCP agents. `recall` returns a gate reason and
refuses when nothing supports the question, instead of inventing an answer.
Per-end-user partitions; every result links to its source.

## Longer

Culva MCP gives an agent memory that can say "I don't know". Answers must be
backed by a stored source: the server returns `gate_reason` and evidence refs,
and abstains with a machine-readable reason when support is missing. Memory is
partitioned per end user inside a tenant, so one customer's context never
leaks into another's recall. Hosted at `https://api.culva.dev/mcp`
(`streamableHttp`, bearer key); a stdio relay ships in this repo for clients
that cannot send headers.

## Metric

Stickiness for this listing is **a second session in the same repository**, not
installs. The shim sends `x-culva-client: culva-mcp/<version>/repo-<hash>`, so a
repeat visit to the same repo is countable from activity rows without storing
paths.

## Tags

mcp, memory, context, agents, rag, personalization, multitenant

## Links

- Repo: https://github.com/VeridicalTech/culva-mcp
- Signup (tracked): https://app.culva.dev/api?utm_source=LISTING&utm_medium=directory
- Registry: `io.github.VeridicalTech/culva-mcp`
