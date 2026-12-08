// Read-only smoke test: starts the shim over stdio, lists tools, and (when a
// key is present) performs one recall. Safe to run against a real account.
//
//   CULVA_API_KEY=culva_live_v1_... node test/smoke.mjs
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import assert from "node:assert/strict";

const key = (process.env.CULVA_API_KEY || "").trim();
assert.ok(key, "CULVA_API_KEY is required");

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [new URL("../src/index.js", import.meta.url).pathname],
  env: {
    PATH: process.env.PATH ?? "",
    CULVA_API_KEY: key,
    CULVA_BASE_URL: process.env.CULVA_BASE_URL || "https://api.culva.dev",
  },
});

const client = new Client({ name: "smoke", version: "0.1.0" }, { capabilities: {} });
await client.connect(transport);

const { tools } = await client.listTools();
const names = tools.map((tool) => tool.name).sort();
// The hosted server also advertises the add_memory / search_memory /
// delete_memory aliases, so assert a subset rather than an exact list.
for (const required of ["delete", "read", "recall", "remember", "status"]) {
  assert.ok(names.includes(required), `missing tool ${required}`);
}

const result = await client.callTool(
  { name: "recall", arguments: { question: "smoke test", top_k: 1, depth: "fast" } },
  undefined,
  { timeout: 45_000 },
);
assert.equal(result.isError ?? false, false, "recall should not error");
const text = result.content?.find((part) => part.type === "text")?.text ?? "";
assert.ok(text.includes("gate_reason"), "recall must report a gate reason");

console.log("smoke ok:", names.join(", "));
await client.close();
