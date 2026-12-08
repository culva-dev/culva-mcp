#!/usr/bin/env node
// stdio MCP server that relays to an Culva memory plane over Streamable HTTP.
//
// Most MCP clients can run a local command; fewer can attach an
// Authorization header to a remote URL. This shim covers the first group
// without reimplementing any tools: every request is forwarded to the hosted
// server, which stays the only place that validates keys, fences tenants and
// decides whether an answer is supported.

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { clientTag, repoId } from "./repo.js";
import { startMemorySpan } from "./trace.js";
import { verifyKey } from "./verify.js";
import {
  CallToolRequestSchema,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

const VERSION = "0.4.0";
// culva.dev is the canonical host and takes over once its DNS is live; the
// service answers on the SPMOS host until then.
const BASE_URL = (process.env.CULVA_BASE_URL || "https://api.spmos.ai").replace(/\/$/, "");
const TIMEOUT_MS = Number(process.env.CULVA_TIMEOUT_MS || 30_000);
// Memory follows the repository by default, so `user_partition` never has to
// be explained. An explicit CULVA_USER_PARTITION still wins (shared or per-person
// setups), and an empty string disables partitioning entirely.
const EXPLICIT_PARTITION = process.env.CULVA_USER_PARTITION;
const PARTITION = (EXPLICIT_PARTITION ?? repoId()).trim();
const API_KEY = (process.env.CULVA_API_KEY || "").trim();

if (process.argv[2] === "init") {
  const { runInit } = await import("./init.js");
  const write = process.argv.includes("--write");
  const open = !process.argv.includes("--no-open");
  const direct = process.argv.includes("--direct");
  process.exit(await runInit({ baseUrl: BASE_URL, verify: (key) => verifyKey(BASE_URL, key), write, open, direct }));
}

if (!API_KEY) {
  process.stderr.write(
    "culva-mcp: CULVA_API_KEY is not set.\n" +
      "Run `npx -y @culva/culva-mcp init` to get one and install in one step.\n",
  );
  process.exit(2);
}

function log(message) {
  process.stderr.write(`culva-mcp: ${message}\n`);
}

let client = null;
let connecting = null;
let partitionFallbackLogged = false;

async function remote() {
  if (client) return client;
  if (connecting) return connecting;
  connecting = (async () => {
    const transport = new StreamableHTTPClientTransport(new URL(`${BASE_URL}/mcp`), {
      requestInit: {
        headers: {
          Authorization: `Bearer ${API_KEY}`,
          "x-culva-client": clientTag(VERSION),
        },
      },
    });
    const next = new Client({ name: "culva-mcp", version: VERSION }, { capabilities: {} });
    await next.connect(transport);
    client = next;
    connecting = null;
    return next;
  })().catch((error) => {
    connecting = null;
    throw error;
  });
  return connecting;
}

// A dropped session must not poison the process: the next call reconnects.
function drop() {
  client = null;
}

async function forward(label, run) {
  const started = Date.now();
  try {
    const result = await run(await remote());
    log(`${label} ok ${Date.now() - started}ms`);
    return result;
  } catch (error) {
    drop();
    log(`${label} failed ${Date.now() - started}ms: ${error?.message || error}`);
    throw error;
  }
}

// Tools whose first-class argument is the repository partition.
const PARTITIONED_TOOLS = new Set([
  "remember",
  "recall",
  "lesson_list",
  "lesson_propose",
  "lesson_review",
  "session_commit",
  "session_distill",
  "skill_apply",
  "skill_create",
  "artifact_add",
  "delegate_key",
]);

function withPartition(name, args) {
  if (!PARTITION) return args;
  if (PARTITIONED_TOOLS.has(name)) {
    return { user_partition: PARTITION, ...(args || {}) };
  }
  return args;
}

function failure(error) {
  const message = error?.message || String(error);
  const hint =
    /40[13]/.test(message) || /auth/i.test(message)
      ? "\nThe key was rejected: check CULVA_API_KEY and that it has memory:read."
      : "";
  return {
    isError: true,
    content: [{ type: "text", text: `Culva request failed: ${message}${hint}` }],
  };
}

const server = new Server(
  { name: "culva-mcp", version: VERSION },
  { capabilities: { tools: {}, prompts: {}, resources: {} } },
);

server.setRequestHandler(ListToolsRequestSchema, () => forward("tools/list", (c) => c.listTools()));
function resultFields(result) {
  try {
    return JSON.parse(result?.content?.[0]?.text || "{}");
  } catch {
    return {};
  }
}

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const name = request.params.name;
  const span = startMemorySpan(name, {
    context: request.params._meta,
    storeId: PARTITION,
    query: request.params.arguments?.question || request.params.arguments?.query,
  });
  const finish = (outcome) => span(outcome);
  const call = (args) =>
    forward(`tools/call ${name}`, (c) =>
      c.callTool({ name, arguments: args }, undefined, { timeout: TIMEOUT_MS }),
    );
  try {
    const result = await call(withPartition(name, request.params.arguments));
    const fields = resultFields(result);
    finish({
      recordCount: name === "recall" && Number.isInteger(fields.evidence_count) ? fields.evidence_count : undefined,
      recordId: name === "delete" ? request.params.arguments?.source_id : undefined,
    });
    return result;
  } catch (error) {
    // A key without memory:partition 403s the moment a partition is sent.
    // One retry without it keeps a partially-scoped key usable instead of
    // making the whole install look broken; isolation is lost, so say so once.
    const scoped = Boolean(PARTITION) && PARTITIONED_TOOLS.has(request.params.name);
    if (scoped && /\b403\b/.test(String(error?.message || ""))) {
      if (!partitionFallbackLogged) {
        log("key lacks memory:partition; falling back to the tenant default partition");
        partitionFallbackLogged = true;
      }
      try {
        const result = await call(request.params.arguments);
        finish({ recordId: name === "delete" ? request.params.arguments?.source_id : undefined });
        return result;
      } catch (retryError) {
        finish({ error: retryError?.message || String(retryError) });
        return failure(retryError);
      }
    }
    finish({ error: error?.message || String(error) });
    return failure(error);
  }
});
server.setRequestHandler(ListPromptsRequestSchema, () => forward("prompts/list", (c) => c.listPrompts()));
server.setRequestHandler(GetPromptRequestSchema, (request) =>
  forward("prompts/get", (c) => c.getPrompt(request.params)),
);
server.setRequestHandler(ListResourcesRequestSchema, () =>
  forward("resources/list", (c) => c.listResources()),
);
server.setRequestHandler(ReadResourceRequestSchema, (request) =>
  forward("resources/read", (c) => c.readResource(request.params)),
);

process.on("uncaughtException", (error) => {
  log(`uncaught: ${error?.message || error}`);
});
process.on("unhandledRejection", (error) => {
  log(`unhandled: ${error?.message || error}`);
});

await server.connect(new StdioServerTransport());
log(`relaying to ${BASE_URL}/mcp${PARTITION ? ` partition=${PARTITION}` : ""}`);

// Surface a broken key at start instead of on the first tool call, but never
// block startup on it: a momentarily unreachable Culva must not kill the client.
remote()
  .then(() => log("remote ready"))
  .catch((error) => log(`remote not ready yet: ${error?.message || error}`));

