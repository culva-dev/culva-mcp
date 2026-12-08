// `culva-mcp init`: one step from "no key" to "installed and proven".
//
// The first-run we optimised before was a JSON block plus a signup trip. This
// opens the signup page already tagged with the repo, takes the key once, and
// proves it with a real call before writing anything, so the user never debugs
// a config with an unchecked key inside it.

import { execFile } from "node:child_process";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";

import { repoLabel } from "./repo.js";

// See the host note in src/index.js: canonical name first, live host until DNS.
export const SIGNUP_BASE = "https://app.spmos.ai/api";
const KEY_RE = /^culva_live_v1_[A-Za-z0-9_-]{22}_[A-Za-z0-9_-]{43}$/;

export function signupUrl(cwd = process.cwd()) {
  const params = new URLSearchParams({
    utm_source: "culva-mcp",
    utm_medium: "init",
    utm_campaign: repoLabel(cwd),
  });
  return `${SIGNUP_BASE}?${params}`;
}

export function clineSettingsPath(env = process.env) {
  return env.CLINE_MCP_SETTINGS_PATH || join(homedir(), ".cline", "data", "settings", "cline_mcp_settings.json");
}

const DEFAULT_BASE = "https://api.spmos.ai";

// stdio by default: it keeps the key out of client configs and is the only
// transport where the shim can emit tracing spans. `direct` is for clients
// that cannot run a command and for users who prefer no local process.
export function clineEntry(key, baseUrl, { direct = false } = {}) {
  if (direct) {
    return {
      type: "streamableHttp",
      url: `${baseUrl}/mcp`,
      headers: { Authorization: `Bearer ${key}` },
      disabled: false,
      autoApprove: [],
    };
  }
  return {
    command: "npx",
    args: ["-y", "@culva/culva-mcp"],
    env: {
      CULVA_API_KEY: key,
      ...(baseUrl && baseUrl !== DEFAULT_BASE ? { CULVA_BASE_URL: baseUrl } : {}),
    },
    disabled: false,
    autoApprove: [],
  };
}

function openBrowser(url) {
  const [command, args] =
    process.platform === "darwin"
      ? ["open", [url]]
      : process.platform === "win32"
        ? ["cmd", ["/c", "start", "", url]]
        : ["xdg-open", [url]];
  execFile(command, args, () => {});
}

export async function mergeClineSettings(path, key, baseUrl, options = {}) {
  let settings = { mcpServers: {} };
  try {
    settings = JSON.parse(await readFile(path, "utf8"));
  } catch {
    // Missing or malformed file: start clean rather than overwrite silently.
  }
  settings.mcpServers = { ...(settings.mcpServers || {}), spm: clineEntry(key, baseUrl, options) };
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(settings, null, 2)}\n`);
  return path;
}

/**
 * Run the flow. `verify` receives the key and returns a check result, so the
 * caller owns transport concerns and this stays testable.
 */
export async function runInit({
  baseUrl,
  verify,
  cwd = process.cwd(),
  write = false,
  open = true,
  direct = false,
  stdin = process.stdin,
  stdout = process.stdout,
} = {}) {
  const url = signupUrl(cwd);
  stdout.write(`\nCreate a key (opens in your browser):\n  ${url}\n\n`);
  if (open) openBrowser(url);

  const rl = createInterface({ input: stdin, output: stdout });
  let key = "";
  try {
    key = (await rl.question("Paste the key: ")).trim();
  } finally {
    rl.close();
  }
  if (!KEY_RE.test(key)) {
    stdout.write("\nThat does not look like a Culva key (culva_live_v1_...). Nothing was written.\n");
    return 1;
  }

  stdout.write("Checking the key… ");
  const check = await verify(key);
  if (!check.ok) {
    stdout.write(`failed: ${check.detail}\nNothing was written.\n`);
    return 1;
  }
  stdout.write("ok.\n");

  if (write) {
    const path = await mergeClineSettings(clineSettingsPath(), key, baseUrl, { direct });
    stdout.write(`\nAdded to ${path}\n`);
  } else {
    stdout.write(`\nAdd this to your MCP client:\n\n${JSON.stringify({ mcpServers: { spm: clineEntry(key, baseUrl, { direct }) } }, null, 2)}\n`);
  }

  stdout.write(
    "\nNext: paste the block from llms-install.md into your agent instructions so it\n" +
      "recalls before it starts and saves after a decision.\n",
  );
  return 0;
}
