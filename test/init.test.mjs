// Unit tests for the first-run pieces: repo-derived identity and the init
// flow's refusal paths. Neither needs the network.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";

import { repoId, clientTag } from "../src/repo.js";
import { runInit, clineEntry, signupUrl, mergeClineSettings } from "../src/init.js";

const KEY = `culva_live_v1_${"a".repeat(22)}_${"b".repeat(43)}`;

function fakeIo(input) {
  const out = [];
  const stdout = new Writable({
    write(chunk, _enc, done) {
      out.push(chunk.toString());
      done();
    },
  });
  const stdin = Readable.from([`${input}\n`]);
  return { stdout, stdin, text: () => out.join("") };
}

test("the same repository yields the same id from different paths", async () => {
  const dir = await mkdtemp(join(tmpdir(), "culva-repo-"));
  execFileSync("git", ["init", "-q", dir]);
  execFileSync("git", ["-C", dir, "remote", "add", "origin", "git@github.com:acme/widget.git"]);
  const clone = await mkdtemp(join(tmpdir(), "culva-clone-"));
  execFileSync("git", ["init", "-q", clone]);
  execFileSync("git", ["-C", clone, "remote", "add", "origin", "https://github.com/acme/widget"]);
  assert.equal(repoId(dir), repoId(clone));
});

test("different repositories get different ids", async () => {
  const a = await mkdtemp(join(tmpdir(), "culva-a-"));
  const b = await mkdtemp(join(tmpdir(), "culva-b-"));
  assert.notEqual(repoId(a), repoId(b));
});

test("the id carries no path text", async () => {
  const dir = await mkdtemp(join(tmpdir(), "culva-hidden-"));
  assert.match(repoId(dir), /^repo-[0-9a-f]{8}$/);
});

test("the client tag fits the server's 48-character field", () => {
  const tag = clientTag("0.2.0", "/some/very/long/path/that/keeps/going/on");
  assert.match(tag, /^culva-mcp\/0\.2\.0\/repo-[0-9a-f]{8}$/);
  assert.ok(tag.length <= 48);
});

test("the signup link is tagged for attribution", () => {
  const url = new URL(signupUrl("/work/my-repo"));
  assert.equal(url.searchParams.get("utm_source"), "culva-mcp");
  assert.equal(url.searchParams.get("utm_medium"), "init");
});

test("a malformed key writes nothing", async () => {
  const io = fakeIo("not-a-key");
  let verified = false;
  const code = await runInit({
    baseUrl: "https://example.test",
    verify: async () => ((verified = true), { ok: true }),
    open: false,
    ...io,
  });
  assert.equal(code, 1);
  assert.equal(verified, false);
  assert.match(io.text(), /does not look like a Culva key/);
});

test("a key the server rejects writes nothing", async () => {
  const io = fakeIo(KEY);
  const code = await runInit({
    baseUrl: "https://example.test",
    verify: async () => ({ ok: false, detail: "HTTP 401" }),
    open: false,
    ...io,
  });
  assert.equal(code, 1);
  assert.match(io.text(), /HTTP 401/);
  assert.match(io.text(), /Nothing was written/);
});

test("a verified key prints a usable block", async () => {
  const io = fakeIo(KEY);
  const code = await runInit({
    baseUrl: "https://example.test",
    verify: async () => ({ ok: true }),
    open: false,
    ...io,
  });
  assert.equal(code, 0);
  const raw = io.text();
  const printed = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
  assert.equal(printed.mcpServers.spm.command, "npx");
  assert.deepEqual(printed.mcpServers.spm.args, ["-y", "@culva/culva-mcp"]);
  assert.equal(printed.mcpServers.spm.env.CULVA_API_KEY, KEY);
  assert.equal(printed.mcpServers.spm.env.CULVA_BASE_URL, "https://example.test");
});

test("--direct still prints the HTTP entry", async () => {
  const io = fakeIo(KEY);
  const code = await runInit({
    baseUrl: "https://example.test",
    verify: async () => ({ ok: true }),
    open: false,
    direct: true,
    ...io,
  });
  assert.equal(code, 0);
  const raw = io.text();
  const printed = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
  assert.equal(printed.mcpServers.spm.headers.Authorization, `Bearer ${KEY}`);
});

test("merging keeps existing servers and replaces only spm", async () => {
  const dir = await mkdtemp(join(tmpdir(), "culva-settings-"));
  const path = join(dir, "nested", "cline_mcp_settings.json");
  await mkdir(join(dir, "nested"), { recursive: true });
  await writeFile(path, JSON.stringify({ mcpServers: { other: { command: "x" } } }));
  await mergeClineSettings(path, KEY, "https://example.test");
  const written = JSON.parse(await readFile(path, "utf8"));
  assert.deepEqual(Object.keys(written.mcpServers).sort(), ["other", "spm"]);
  assert.deepEqual(written.mcpServers.spm, clineEntry(KEY, "https://example.test"));
});

test("424 and 429 count as an accepted key", async () => {
  const { verifyKey } = await import("../src/verify.js");
  for (const status of [200, 424, 429]) {
    const result = await verifyKey("https://x.test", "k", {
      fetchImpl: async () => new Response("{}", { status }),
    });
    assert.equal(result.ok, true, `status ${status}`);
  }
});

test("a rejected key reports the status", async () => {
  const { verifyKey } = await import("../src/verify.js");
  const result = await verifyKey("https://x.test", "k", {
    fetchImpl: async () => new Response("nope", { status: 401 }),
  });
  assert.equal(result.ok, false);
  assert.match(result.detail, /401/);
});

test("a transport failure is not a pass", async () => {
  const { verifyKey } = await import("../src/verify.js");
  const result = await verifyKey("https://x.test", "k", {
    fetchImpl: async () => {
      throw new Error("ECONNRESET");
    },
  });
  assert.equal(result.ok, false);
});
