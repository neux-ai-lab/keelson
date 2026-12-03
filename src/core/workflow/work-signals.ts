// What the working tree says about the current change: the inputs every
// ticket/PR decision is derived from. Pure — the CLI collects, this interprets.
import { ticketIdFromBranch } from "@/core/discovery/git.ts";

export interface WorkSignals {
  branch: string;
  base: string;
  files: string[];
  commits: string[];
}

/**
 * Provider search APIs degrade badly with long queries — `gh issue list --search`
 * matches titles AND bodies, so 30 tokens matches nothing at all.
 */
export const MAX_QUERY_TOKENS = 6;

/** Words that carry no signal about *which* ticket this work belongs to. */
const STOPWORDS = new Set([
  "src", "lib", "dist", "test", "tests", "spec", "specs", "index", "main",
  "fix", "fixes", "chore", "feat", "feature", "refactor", "docs", "doc",
  "style", "build", "update", "updates", "add", "adds", "remove", "removes",
  "wip", "merge", "revert", "bump", "init", "the", "and", "for", "with",
  "node", "modules", "config", "temp", "tmp",
]);

const TOKEN_SEPARATOR = /[^a-z0-9]+/;
const FILE_EXTENSION = /\.[a-z0-9]+$/i;
const DIGITS_ONLY = /^\d+$/;
/** `git log --oneline` prefixes each subject with an abbreviated SHA. */
const HEX_BLOB = /^[0-9a-f]{7,40}$/;

function tokensFrom(text: string): string[] {
  return text.toLowerCase().split(TOKEN_SEPARATOR).filter(Boolean);
}

function tokensFromPath(file: string): string[] {
  return tokensFrom(file.replace(FILE_EXTENSION, ""));
}

function isUsefulToken(token: string): boolean {
  if (token.length <= 2) return false;
  if (STOPWORDS.has(token)) return false;
  if (DIGITS_ONLY.test(token)) return false;
  return !HEX_BLOB.test(token);
}

/**
 * The query handed to the ticket provider. A ticket id encoded in the branch is
 * id-grade evidence, so it short-circuits to an exact-id lookup; otherwise commit
 * subjects lead (more semantic than paths) and the result is capped.
 */
export function searchQueryFor(s: WorkSignals): string {
  const branchId = ticketIdFromBranch(s.branch);
  if (branchId) return branchId;

  const candidates = [...s.commits.flatMap(tokensFrom), ...s.files.flatMap(tokensFromPath)];
  const picked: string[] = [];
  const seen = new Set<string>();
  for (const token of candidates) {
    if (!isUsefulToken(token) || seen.has(token)) continue;
    seen.add(token);
    picked.push(token);
    if (picked.length === MAX_QUERY_TOKENS) break;
  }
  return picked.join(" ");
}

/** Evidence shown to the human alongside any question, so the ask is answerable. */
export function diffSummaryLines(s: WorkSignals): string[] {
  const lines = [`- branch: ${s.branch || "(none)"}`];
  lines.push(`- base: ${s.base} (${s.files.length} files, ${s.commits.length} commits)`);
  for (const commit of s.commits.slice(0, 3)) lines.push(`- commit: ${commit}`);
  return lines;
}
