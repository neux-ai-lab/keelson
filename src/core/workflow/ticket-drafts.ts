// Drafting a ticket from the working diff.
//
// Hard rule: every word of the draft must be traceable to the signals. The CLI
// must never invent scope, intent or acceptance criteria the human did not write —
// a fabricated ticket is worse than no ticket, because it looks authoritative.
import type { CreateTicketInput } from "@/core/models.ts";
import type { WorkSignals } from "@/core/workflow/work-signals.ts";
import { changedFileLines, commitLines, commitSubject } from "@/core/workflow/work-summary.ts";

/** Conventional-commit prefix, stripped so the title reads as a ticket, not a commit. */
const COMMIT_PREFIX = /^(feat|fix|chore|docs|refactor|style|test|build|perf|ci)(\([^)]*\))?!?:\s*/i;

function topLevelDirs(files: string[]): string[] {
  const dirs = new Set<string>();
  for (const file of files) {
    const [head] = file.split("/");
    if (head) dirs.add(head);
  }
  return [...dirs];
}

export function draftTitleFromWork(s: WorkSignals): string {
  const firstCommit = s.commits[0];
  if (firstCommit) {
    const stripped = commitSubject(firstCommit).replace(COMMIT_PREFIX, "").trim();
    if (stripped) return stripped;
  }
  const dirs = topLevelDirs(s.files).slice(0, 2);
  if (dirs.length > 0) return `Update ${dirs.join(", ")}`;
  return "Update";
}

export function draftTicketFromWork(s: WorkSignals): CreateTicketInput {
  const bodyLines = ["Detected from the working diff.", ""];
  bodyLines.push(`Branch: ${s.branch || "(none)"}`, `Base: ${s.base}`, "");

  const commits = commitLines(s.commits);
  if (commits.length > 0) bodyLines.push(...commits, "");

  const changed = changedFileLines(s.files);
  if (changed.length > 0) bodyLines.push(...changed);

  if (commits.length === 0 && changed.length === 0) {
    bodyLines.push("No commits or changed files were detected.");
  }

  return { title: draftTitleFromWork(s), body: bodyLines.join("\n").trim() + "\n" };
}
