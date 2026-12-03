// Jira over the REST v3 API (basic auth with email + token).
import type { CreateTicketInput, Ticket, UpdateTicketInput } from "@/core/models.ts";
import { BaseTransportProvider } from "@/transports/base-provider.ts";
import {
  jiraCreatedIssueSchema,
  jiraIssueResponseSchema,
  jiraSearchResponseSchema,
  parseValue,
} from "@/transports/schemas.ts";

const SEARCH_PAGE_SIZE = 10;
/** `fetch` has no default timeout — without this a hung host hangs the CLI. */
const REQUEST_TIMEOUT_MS = 10_000;

/** Plain text → Atlassian Document Format, one paragraph per non-empty line. */
function toAdf(text: string): unknown {
  const content = text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => ({ type: "paragraph", content: [{ type: "text", text: line }] }));
  return { type: "doc", version: 1, content };
}

export class JiraAPIAdapter extends BaseTransportProvider {
  readonly id = "jira:api";
  readonly transport = "api" as const;
  readonly provider = "jira";

  private base(): string {
    const base = process.env["JIRA_URL"] ?? "";
    if (!base) throw new Error("JIRA_URL not set");
    return base.replace(/\/$/, "");
  }

  private headers(): Record<string, string> {
    const email = process.env["JIRA_EMAIL"] ?? "";
    const token = process.env["JIRA_API_TOKEN"] ?? "";
    return {
      "Content-Type": "application/json",
      Authorization: `Basic ${Buffer.from(`${email}:${token}`).toString("base64")}`,
    };
  }

  async search(query: string): Promise<Ticket[]> {
    const jql = encodeURIComponent(`text ~ ${JSON.stringify(query)}`);
    const res = await fetch(`${this.base()}/rest/api/3/search?jql=${jql}&maxResults=${SEARCH_PAGE_SIZE}`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Jira API ${res.status}`);
    const parsed = parseValue(jiraSearchResponseSchema, await res.json());
    if (!parsed) return [];
    return parsed.issues.map((issue) => ({ id: issue.key, title: issue.fields.summary, provider: "jira" }));
  }

  async get(id: string): Promise<Ticket | null> {
    const res = await fetch(`${this.base()}/rest/api/3/issue/${encodeURIComponent(id)}`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const parsed = parseValue(jiraIssueResponseSchema, await res.json());
    return parsed ? { id: parsed.key, title: parsed.fields.summary, provider: "jira" } : null;
  }

  async create(input: CreateTicketInput): Promise<Ticket> {
    const res = await fetch(`${this.base()}/rest/api/3/issue`, {
      method: "POST",
      headers: this.headers(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      body: JSON.stringify({
        fields: {
          project: { key: process.env["JIRA_PROJECT"] ?? "" },
          summary: input.title,
          // REST v3 rejects a plain string here: description must be an ADF document.
          ...(input.body ? { description: toAdf(input.body) } : {}),
          issuetype: { name: "Task" },
        },
      }),
    });
    if (!res.ok) throw new Error(`Jira API ${res.status}`);
    const parsed = parseValue(jiraCreatedIssueSchema, await res.json());
    if (!parsed) throw new Error("Jira issue create returned an unrecognised payload");
    return { id: parsed.key, title: input.title, provider: "jira" };
  }

  async update(id: string, input: UpdateTicketInput): Promise<Ticket> {
    const res = await fetch(`${this.base()}/rest/api/3/issue/${encodeURIComponent(id)}`, {
      method: "PUT",
      headers: this.headers(),
      body: JSON.stringify({ fields: { summary: input.title } }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Jira API ${res.status}`);
    return (await this.get(id)) ?? { id, title: input.title ?? id, provider: "jira" };
  }
}
