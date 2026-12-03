// Git host detection (§20, §21).
import { sh } from "@/core/shell.ts";
import type { Detection } from "@/core/models.ts";

export function detectGitHost(cwd: string, override?: string): Detection {
  if (override && override !== "generic") {
    return { kind: "git", name: override, confidence: 1, evidence: ["explicit config repository.host"] };
  }
  let remotes = "";
  try { remotes = sh("git remote -v", { cwd, shouldSilenceStderr: true, timeoutMs: 5000 }); } catch { /* no git */ }
  const lower = remotes.toLowerCase();
  if (lower.includes("gitlab")) return { kind: "git", name: "gitlab", confidence: 0.95, evidence: ["git remote points to GitLab"] };
  if (lower.includes("github")) return { kind: "git", name: "github", confidence: 0.95, evidence: ["git remote points to GitHub"] };
  if (remotes.trim()) return { kind: "git", name: "generic", confidence: 0.5, evidence: ["git remote present (unknown host)"] };
  return { kind: "git", name: override ?? "github", confidence: 0.3, evidence: ["no git remote; using default/config"] };
}

export function currentBranch(cwd: string): string {
  try {
    return sh("git rev-parse --abbrev-ref HEAD", { cwd, shouldSilenceStderr: true, timeoutMs: 5000 }).trim();
  } catch { return ""; }
}

export function listBranches(cwd: string): string[] {
  try {
    const out = sh("git branch --format='%(refname:short)'", { cwd, shouldSilenceStderr: true, timeoutMs: 5000 });
    return out.split("\n").map((s) => s.trim().replace(/^'/, "").replace(/'$/, "")).filter(Boolean);
  } catch { return []; }
}

export interface BranchTicketRef {
  id: string;
  /**
   * False when the id was inferred from a bare leading number (`fix/42-reset`),
   * which is indistinguishable from a year or a date (`feat/2024-migration`).
   * Callers must verify an uncertain id against the provider before attaching it.
   */
  isCertain: boolean;
}

/** `AUTH-421` — a provider key is unambiguous. */
const PROVIDER_KEY = /([A-Z]{2,10}-\d+)/;
/** `#42` — an explicit hash is unambiguous. */
const EXPLICIT_HASH = /#(\d+)/;
/** `42-reset` or `fix/42-reset` — the convention `gh issue develop` creates. */
const LEADING_NUMBER = /^(?:[a-z][a-z0-9]*\/)?(\d{1,6})-/;

export function branchTicketRef(branch: string): BranchTicketRef | null {
  const key = branch.match(PROVIDER_KEY)?.[1];
  if (key) return { id: key, isCertain: true };

  const hash = branch.match(EXPLICIT_HASH)?.[1];
  if (hash) return { id: `#${hash}`, isCertain: true };

  const leading = branch.match(LEADING_NUMBER)?.[1];
  if (leading) return { id: `#${leading}`, isCertain: false };

  return null;
}

export function ticketIdFromBranch(branch: string): string | null {
  return branchTicketRef(branch)?.id ?? null;
}
