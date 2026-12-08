// Stable, non-identifying repo identity.
//
// Memory should follow the repository, not the shell. Deriving the partition
// here keeps `user_partition` off the user's plate: two sessions in the same
// checkout land in the same partition, two checkouts of different repos never
// meet, and the label carries no path text.
//
// The remote URL is preferred because it survives clones to other machines;
// the path is a local fallback. Both are hashed, never printed.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { basename } from "node:path";

function remote(cwd) {
  try {
    const url = execFileSync("git", ["remote", "get-url", "origin"], {
      cwd,
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 2_000,
    })
      .toString()
      .trim();
    // Normalise the two spellings of the same repo so clones agree.
    return url.replace(/^git@([^:]+):/, "https://$1/").replace(/\.git$/, "");
  } catch {
    return "";
  }
}

export function repoId(cwd = process.cwd()) {
  const source = remote(cwd) || `path:${cwd}`;
  const digest = createHash("sha256").update(source).digest("hex").slice(0, 8);
  return `repo-${digest}`;
}

export function repoLabel(cwd = process.cwd()) {
  return basename(cwd).toLowerCase().replace(/[^a-z0-9._-]/g, "-").slice(0, 24) || "repo";
}

/** Client header: identifies the shim, its version, and the repo. */
export function clientTag(version, cwd = process.cwd()) {
  return `culva-mcp/${version}/${repoId(cwd)}`.slice(0, 48);
}
