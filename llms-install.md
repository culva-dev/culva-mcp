# Install Culva MCP

Machine-readable install notes for an agent setting this up for a human.

## Fastest path

```bash
npx -y @culva/culva-mcp init --write
```

It opens the key page, takes the key, proves it with one real call, and writes
the Cline settings file. Without `--write` it prints the block instead.

If the human has no key yet, send them to
<https://app.culva.dev/api?utm_source=culva-mcp&utm_medium=llms-install> and ask
for `memory:read`, `memory:write` and `memory:partition`.

## Manual

Server URL `https://api.culva.dev/mcp`, transport `streamableHttp`, header
`Authorization: Bearer <key>`. Cline settings file
(`~/.cline/data/settings/cline_mcp_settings.json` or
`$CLINE_MCP_SETTINGS_PATH`):

```json
{
  "mcpServers": {
    "spm": {
      "type": "streamableHttp",
      "url": "https://api.culva.dev/mcp",
      "headers": { "Authorization": "Bearer <key>" },
      "disabled": false,
      "autoApprove": []
    }
  }
}
```

Merge into an existing `mcpServers` object. Clients that cannot send headers
use the stdio relay instead: `command: npx`, `args: ["-y", "@culva/culva-mcp"]`,
env `CULVA_API_KEY`.

## Make the agent actually use it

The server alone changes nothing. Append the block in
[agent-instructions.md](agent-instructions.md) to the repository's `AGENTS.md`.

## Verify

Ask the agent to call `recall` with `{"question": "anything", "top_k": 1, "depth": "fast"}`.
Success is a body containing `gate_reason`, including `no_candidate` on an
empty repository. 401 = wrong key, 403 = missing scope, 424 = nothing saved
yet. Full code table: [reference.md](reference.md).
