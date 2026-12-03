// `gh`/`glab` JSON output is external data: parsed with Zod, never trusted via `as`.
// A payload that does not match is dropped rather than propagated half-typed.
import { z } from "zod";

export const githubPullRequestSchema = z.object({
  number: z.number(),
  title: z.string(),
  headRefName: z.string(),
  baseRefName: z.string(),
  state: z.string(),
  isDraft: z.boolean().default(false),
  url: z.string().optional(),
  body: z.string().default(""),
});

export const gitlabMergeRequestSchema = z.object({
  iid: z.number(),
  title: z.string(),
  source_branch: z.string(),
  target_branch: z.string(),
  state: z.string(),
  draft: z.boolean().optional(),
  web_url: z.string().optional(),
  description: z.string().default(""),
});

/** Minimal shape `glab mr create --output json` returns. */
export const gitlabCreatedMergeRequestSchema = z.object({
  iid: z.number(),
  web_url: z.string().optional(),
});

export type GithubPullRequestPayload = z.infer<typeof githubPullRequestSchema>;
export type GitlabMergeRequestPayload = z.infer<typeof gitlabMergeRequestSchema>;

/** Parses one payload, returning null instead of throwing on unexpected shapes. */
export function parsePayload<T>(schema: z.ZodType<T>, raw: string): T | null {
  try {
    const result = schema.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

/** Parses an array payload, discarding entries that do not match. */
export function parsePayloadList<T>(schema: z.ZodType<T>, raw: string): T[] {
  try {
    const parsed = z.array(z.unknown()).safeParse(JSON.parse(raw || "[]"));
    if (!parsed.success) return [];
    return parsed.data.flatMap((entry) => {
      const result = schema.safeParse(entry);
      return result.success ? [result.data] : [];
    });
  } catch {
    return [];
  }
}
