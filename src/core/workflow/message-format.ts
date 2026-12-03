// Shared by commit subjects and PR/MR titles: one way to fill a format string,
// one way to infer the change type, one way to spot AI attribution lines.
import type { Ticket } from "@/core/models.ts";

export interface MessageTokens {
  type: string;
  /** Defaults to the ticket id; empty collapses `({scope})` away. */
  scope?: string;
  ticket?: string;
  summary: string;
}

const CONVENTIONAL_HEADER = /^(\w+)(?:\([^)]*\))?!?:\s*(.+)$/;
/** Branch prefixes that are not change types. */
const BRANCH_TYPE_ALIASES: Record<string, string> = { feature: "feat", bugfix: "fix", hotfix: "fix" };

export function renderFormat(format: string, tokens: MessageTokens): string {
  const values: Record<string, string> = {
    type: tokens.type,
    scope: tokens.scope ?? tokens.ticket ?? "",
    ticket: tokens.ticket ?? "",
    summary: tokens.summary,
  };
  return format
    .replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "")
    .replace(/\(\s*\)|\[\s*\]/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+:/g, ":")
    .trim();
}

/** Lowercase first letter unless it starts an acronym ("API", "CI"); no trailing period. */
export function normalizeSummary(text: string): string {
  const trimmed = text.trim().replace(/\.+$/, "");
  const [first = "", second = ""] = trimmed;
  const isAcronym = second !== "" && second === second.toUpperCase() && /[A-Z]/.test(second);
  return isAcronym ? trimmed : first.toLowerCase() + trimmed.slice(1);
}

/** `fix: handle x` → { type: "fix", summary: "handle x" }. */
export function parseConventional(subject: string): { type: string; summary: string } | null {
  const match = subject.match(CONVENTIONAL_HEADER);
  return match?.[1] && match[2] ? { type: match[1].toLowerCase(), summary: match[2] } : null;
}

export function inferType(opts: { branch: string; commits: string[]; types: string[] }): string {
  const prefix = opts.branch.split("/")[0]?.toLowerCase() ?? "";
  const fromBranch = BRANCH_TYPE_ALIASES[prefix] ?? prefix;
  if (opts.types.includes(fromBranch)) return fromBranch;
  for (const commit of opts.commits) {
    const parsed = parseConventional(commit);
    if (parsed && opts.types.includes(parsed.type)) return parsed.type;
  }
  return opts.types.includes("feat") ? "feat" : (opts.types[0] ?? "feat");
}

/** What the change does, from the best evidence available — never invented. */
export function inferSummary(opts: { ticket: Ticket | null; commits: string[]; files: string[] }): string {
  if (opts.ticket && opts.ticket.title !== opts.ticket.id) return normalizeSummary(opts.ticket.title);
  const first = opts.commits[0];
  if (first) return normalizeSummary(parseConventional(first)?.summary ?? first);
  if (opts.files.length > 0) return `update ${opts.files.slice(0, 2).join(", ")}`;
  return "update";
}

/** Lines that match any forbidden pattern (case-insensitive), for an error message. */
export function forbiddenLines(text: string, patterns: string[]): string[] {
  const regexes = patterns.map((p) => new RegExp(p, "i"));
  return text.split("\n").filter((line) => regexes.some((re) => re.test(line.trim())));
}
