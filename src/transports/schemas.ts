// Ticket-system CLI and HTTP payloads. Every adapter parses through these rather
// than asserting a shape onto `JSON.parse`/`res.json()` output.
import { z } from "zod";

export const linearIssueSchema = z.object({
  id: z.string(),
  /** Human key such as `AUTH-421`; what branches, PR bodies and magic words use. */
  identifier: z.string().optional(),
  title: z.string().optional(),
  url: z.string().optional(),
  status: z.string().optional(),
  description: z.string().optional(),
});

export const linearIssueListSchema = z.array(linearIssueSchema);

export const linearSearchResponseSchema = z.object({
  data: z.object({ issues: z.object({ nodes: z.array(linearIssueSchema) }) }),
});

export const linearGetResponseSchema = z.object({
  data: z.object({ issue: linearIssueSchema.nullable() }),
});

export const linearCreateResponseSchema = z.object({
  data: z.object({ issueCreate: z.object({ issue: linearIssueSchema }) }),
});

export const jiraSearchResponseSchema = z.object({
  issues: z.array(z.object({ key: z.string(), fields: z.object({ summary: z.string() }) })),
});

export const jiraIssueResponseSchema = z.object({
  key: z.string(),
  fields: z.object({ summary: z.string(), description: z.unknown().optional() }),
});

export const jiraCreatedIssueSchema = z.object({ key: z.string() });

export const githubIssueSchema = z.object({
  number: z.number(),
  title: z.string(),
  url: z.string().optional(),
  body: z.string().optional(),
  state: z.string().optional(),
});

export const githubIssueListSchema = z.array(githubIssueSchema);

export const githubRestIssueSchema = z.object({
  number: z.number(),
  title: z.string().optional(),
  html_url: z.string().optional(),
  body: z.string().nullable().optional(),
  state: z.string().optional(),
});

export const githubRestSearchResponseSchema = z.object({
  items: z.array(githubRestIssueSchema),
});

export type LinearIssuePayload = z.infer<typeof linearIssueSchema>;
export type GithubIssuePayload = z.infer<typeof githubIssueSchema>;
export type GithubRestIssuePayload = z.infer<typeof githubRestIssueSchema>;

/** Parses a JSON string, returning null on malformed or unexpected payloads. */
export function parseJson<T>(schema: z.ZodType<T>, raw: string): T | null {
  try {
    const result = schema.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

/** Parses an already-decoded value (e.g. `await res.json()`). */
export function parseValue<T>(schema: z.ZodType<T>, value: unknown): T | null {
  const result = schema.safeParse(value);
  return result.success ? result.data : null;
}
