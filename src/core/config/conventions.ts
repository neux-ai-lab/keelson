// Commit and PR/MR conventions: what a title, a description and a commit message
// may contain. Lives apart from `schema.ts` so each stays under the size limit.
import { z } from "zod";

/** Conventional Commits types, in the order they are suggested. */
export const DEFAULT_COMMIT_TYPES = [
  "feat", "fix", "refactor", "perf", "test", "docs", "build", "ci", "chore", "style", "revert",
];

/**
 * Lines an AI harness adds on its own: co-author trailers, session links and
 * "generated with" footers. The history and the PR must read as the team's work.
 * Matched case-insensitively against each line.
 */
export const AI_ATTRIBUTION_PATTERNS = [
  "^co-authored-by:",
  "claude-session:",
  "claude\\.ai/code",
  "generated with \\[?claude",
  "noreply@anthropic\\.com",
  "🤖",
];

const regexSchema = z.string().refine((p) => {
  try {
    new RegExp(p, "i");
    return true;
  } catch {
    return false;
  }
}, "is not a valid regex");

export const commitConventionsSchema = z.object({
  /** Tokens: {type} {scope} {ticket} {summary}. An empty `()` collapses. */
  format: z.string().optional(),
  types: z.array(z.string()).optional(),
  maxSubjectLength: z.number().int().positive().optional(),
  /** False: subject line only — no body paragraph. */
  allowBody: z.boolean().optional(),
  /** False: no `Key: value` trailers (Co-Authored-By, Signed-off-by, …). */
  allowTrailers: z.boolean().optional(),
  requireTicket: z.boolean().optional(),
  forbiddenPatterns: z.array(regexSchema).optional(),
}).strict();

export const pullRequestConventionsSchema = z.object({
  autoLink: z.boolean().optional(),
  detectStacks: z.boolean().optional(),
  avoidDuplicates: z.boolean().optional(),
  /** Tokens: {type} {scope} {ticket} {summary}. */
  titleFormat: z.string().optional(),
  maxTitleLength: z.number().int().positive().optional(),
  /**
   * Template file for the description, relative to the repo root. When unset:
   * `.keelson/pr-template.md`, then the host's own template, then the built-in one.
   */
  template: z.string().optional(),
  /** Template sections to leave out, by heading text (case-insensitive), e.g. ["Files"]. */
  omitSections: z.array(z.string()).optional(),
  forbiddenPatterns: z.array(regexSchema).optional(),
}).strict();

export type CommitConventions = z.infer<typeof commitConventionsSchema>;
export type PullRequestConventions = z.infer<typeof pullRequestConventionsSchema>;

export const DEFAULT_COMMIT_CONVENTIONS: Required<Omit<CommitConventions, "forbiddenPatterns">> & {
  forbiddenPatterns: string[];
} = {
  format: "{type}({scope}): {summary}",
  types: DEFAULT_COMMIT_TYPES,
  maxSubjectLength: 72,
  allowBody: false,
  allowTrailers: false,
  requireTicket: false,
  forbiddenPatterns: AI_ATTRIBUTION_PATTERNS,
};

/** Where `init` writes the editable PR/MR description template. */
export const PROJECT_PR_TEMPLATE = ".keelson/pr-template.md";

export const DEFAULT_PR_CONVENTIONS = {
  autoLink: true,
  detectStacks: true,
  avoidDuplicates: true,
  titleFormat: "{type}({scope}): {summary}",
  maxTitleLength: 72,
  template: PROJECT_PR_TEMPLATE,
  omitSections: [] as string[],
  forbiddenPatterns: AI_ATTRIBUTION_PATTERNS,
};
