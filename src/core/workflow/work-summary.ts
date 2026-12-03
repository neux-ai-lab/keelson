// Shared rendering of "what changed" lists, so a PR body and a ticket draft
// describing the same work can never drift apart.

/** `git log --oneline` prints `<abbrev sha> <subject>`. */
const LEADING_SHA = /^[0-9a-f]{7,40}\s+/;

/** The commit subject alone — a SHA is noise in a title or a search query. */
export function commitSubject(oneline: string): string {
  return oneline.replace(LEADING_SHA, "").trim();
}

/** Cap on listed files — a PR body with 400 paths is unreadable. */
export const MAX_LISTED_FILES = 20;

export function commitLines(commits: string[]): string[] {
  if (commits.length === 0) return [];
  return ["Commits:", ...commits.map((c) => `- ${c}`)];
}

export function changedFileLines(files: string[]): string[] {
  if (files.length === 0) return [];
  const listed = files.slice(0, MAX_LISTED_FILES).map((f) => `- ${f}`);
  const remaining = files.length - MAX_LISTED_FILES;
  if (remaining > 0) listed.push(`- …and ${remaining} more`);
  return ["Changed:", ...listed];
}
