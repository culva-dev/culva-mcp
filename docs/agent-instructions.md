# Paste into your agent instructions

The server is only half of it: the agent has to reach for it without being
told. Paste this into `AGENTS.md`, `CLAUDE.md`, or the equivalent your client
reads at the start of a session.

```markdown
## Project memory (Culva)

Tools live under the `spm` server. They are not optional reading — use them.

- Before starting work, call `recall` once with what you are about to do, e.g.
  "how did we decide to handle retries here". Use whatever comes back.
- After a decision the next session would need (a schema choice, a rejected
  approach and why, a deploy constraint), call `remember` with one or two
  sentences and `source_kind: "user"`.
- A `recall` that returns `gate_reason` other than `passed` is not an error and
  not permission to guess: say what is unknown instead of inventing it.
- Do not save progress narration ("started task"), only decisions and facts.
```

Notes:

- `remember` needs `idempotency_key`; use a stable string such as
  `decision:<short-slug>` so a retried call does not write twice.
- Memory is partitioned per repository automatically. Do not pass
  `user_partition` unless the client was installed for a shared account.
- Keep what you save short. A line that needs its own context to make sense is
  a poor memory; prefer "retries capped at 3 because the upstream 502s under
  load" over a transcript excerpt.
