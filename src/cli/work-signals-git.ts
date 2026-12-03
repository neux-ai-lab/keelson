// Reading the working tree. Every call degrades to empty rather than throwing:
// a PR plan computed from no diff is still useful, a crash is not.
import { sh, shellQuote } from "@/core/shell.ts";
import type { WorkSignals } from "@/core/workflow/work-signals.ts";

/** Matches the cap `searchQueryFor` and the PR body assume. */
const MAX_COMMITS = 20;

function changedFiles(cwd: string, base: string): string[] {
  try {
    // Braces group the fallback chain: a trailing `2>/dev/null` would otherwise
    // redirect only the last command, letting `git diff`'s usage text escape.
    const raw = sh(
      `{ git diff --name-only ${shellQuote(base)}...HEAD || git diff --name-only HEAD || true; }`,
      { cwd, shouldSilenceStderr: true },
    );
    return raw.split("\n").map((line) => line.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

function recentCommits(cwd: string, base: string): string[] {
  try {
    const raw = sh(`{ git log --oneline ${shellQuote(base)}..HEAD | head -${MAX_COMMITS} || true; }`, {
      cwd,
      shouldSilenceStderr: true,
    });
    return raw.split("\n").map((line) => line.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

export function collectWorkSignals(opts: { cwd: string; branch: string; base: string }): WorkSignals {
  return {
    branch: opts.branch,
    base: opts.base,
    files: changedFiles(opts.cwd, opts.base),
    commits: recentCommits(opts.cwd, opts.base),
  };
}
