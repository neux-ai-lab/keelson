// The `commit-msg` git hook: the enforcement point that does not depend on an agent
// following its skill. A harness that appends `Co-Authored-By` or a session link
// gets the commit rejected, with the reason, and has to retry with a clean message.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { sh, shellQuote } from "@/core/shell.ts";

const MARKER = "# managed-by: keelson";

/**
 * How to call this CLI from a hook. A compiled binary is `process.execPath` itself,
 * and its argv[1] is a virtual `/$bunfs/…` path. Run from source — directly, or via a
 * `keelson` symlink to `src/cli/index.ts` — argv[1] is a real file to hand to bun.
 */
export function selfCommand(): string {
  const script = process.argv[1];
  if (script && !script.startsWith("/$bunfs/") && existsSync(script)) {
    return `${shellQuote(process.execPath)} ${shellQuote(resolve(script))}`;
  }
  return shellQuote(process.execPath);
}

export function hooksDir(cwd: string): string {
  const raw = sh("git rev-parse --git-path hooks", { cwd, shouldSilenceStderr: true }).trim();
  return isAbsolute(raw) ? raw : join(cwd, raw);
}

export function hookScript(command: string): string {
  return [
    "#!/bin/sh",
    MARKER,
    "# Rejects commit messages that break the conventions in .keelson/config.json",
    "# (Conventional Commits subject, no body, no Co-Authored-By / session trailers).",
    `exec ${command} commit lint --file "$1"`,
    "",
  ].join("\n");
}

export type HookInstall =
  | { status: "installed" | "updated" | "plan"; path: string }
  | { status: "conflict"; path: string; reason: string };

export function installCommitHook(cwd: string, opts: { isConfirmed: boolean; isForced: boolean }): HookInstall {
  const dir = hooksDir(cwd);
  const path = join(dir, "commit-msg");
  const hasExisting = existsSync(path);
  if (hasExisting && !readFileSync(path, "utf8").includes(MARKER) && !opts.isForced) {
    return { status: "conflict", path, reason: "a commit-msg hook not managed by keelson already exists; re-run with --force to replace it" };
  }
  if (!opts.isConfirmed) return { status: "plan", path };
  mkdirSync(dir, { recursive: true });
  writeFileSync(path, hookScript(selfCommand()));
  chmodSync(path, 0o755);
  return { status: hasExisting ? "updated" : "installed", path };
}
