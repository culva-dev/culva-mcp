# Security

## What leaves your machine

With the hosted path: the key, the tool arguments, and the text you ask to
remember. With the stdio shim the same data is relayed; nothing is stored
locally. No telemetry, no repository scanning beyond what the agent passes.

## Boundary

- The key identifies one tenant. The server fences every read and write by
  that tenant; a key cannot see another tenant's memory.
- `user_partition` fences end users inside a tenant. Use it whenever more than
  one person shares a key.
- Answers are gate-checked: an unsupported question returns an abstention with
  a reason instead of a guess.

## Key handling

- Send keys in the `Authorization` header only, never in a URL.
- Give the smallest scope that works: `memory:read` to answer questions, add
  `memory:write` to save, `memory:partition` only when partitions are used.
- Keys are revocable at https://app.culva.dev/api and expire if you set an
  expiry. Rotate after pasting one into a shared config.

## Prompt-injection surface

Recalled text originated in some transcript, so it is context, not policy.
Expect the agent to treat it as data. Sources are linked (`console_url`) so a
human can check the origin.

## Reporting

Open an issue, or mail security@culva.dev for anything that should not be
public. culva.dev mail is still being provisioned, so copy security@spmos.ai,
which receives today.
