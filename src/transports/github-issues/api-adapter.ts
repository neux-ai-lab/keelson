// GitHub Issues over the REST API.
import type { Capabilities } from "@/core/capabilities.ts";
import { TICKET_READ_CAPABILITIES } from "@/core/capabilities.ts";
import type { CreateTicketInput, Ticket, UpdateTicketInput } from "@/core/models.ts";
import { BaseTransportProvider } from "@/transports/base-provider.ts";
import type { GithubRestIssuePayload } from "@/transports/schemas.ts";
import {
  githubRestIssueSchema,
  githubRestSearchResponseSchema,
  parseValue,
} from "@/transports/schemas.ts";

const SEARCH_PAGE_SIZE = 10;
/** `fetch` has no default timeout — without this a hung host hangs the CLI. */
const REQUEST_TIMEOUT_MS = 10_000;

function toTicket(payload: GithubRestIssuePayload, fallbackTitle?: string): Ticket {
  return {
    id: `#${payload.number}`,
    title: payload.title ?? fallbackTitle ?? `#${payload.number}`,
    url: payload.html_url,
    provider: "github-issues",
    status: payload.state,
    body: payload.body ?? undefined,
  };
}

export class GitHubIssuesAPIAdapter extends BaseTransportProvider {
  readonly id = "github-issues:api";
  readonly transport = "api" as const;
  readonly provider = "github-issues";

  override capabilities(): Capabilities {
    return { ...TICKET_READ_CAPABILITIES, canCreateTicket: true, canUpdateTicket: true };
  }

  private repo(): string {
    const repo = process.env["GITHUB_REPOSITORY"] ?? "";
    if (!repo) throw new Error("GITHUB_REPOSITORY not set (owner/repo)");
    return repo;
  }

  private headers(): Record<string, string> {
    const token = process.env["GH_TOKEN"] ?? process.env["GITHUB_TOKEN"] ?? "";
    return { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}` };
  }

  private request(url: string, init: RequestInit = {}): Promise<Response> {
    return fetch(url, { ...init, headers: this.headers(), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  }

  async search(query: string): Promise<Ticket[]> {
    const q = encodeURIComponent(`repo:${this.repo()} is:issue ${query}`);
    const res = await this.request(`https://api.github.com/search/issues?q=${q}&per_page=${SEARCH_PAGE_SIZE}`);
    if (!res.ok) throw new Error(`GitHub API ${res.status}`);
    const parsed = parseValue(githubRestSearchResponseSchema, await res.json());
    return (parsed?.items ?? []).map((item) => toTicket(item));
  }

  async get(id: string): Promise<Ticket | null> {
    const number = id.replace("#", "");
    const res = await this.request(`https://api.github.com/repos/${this.repo()}/issues/${number}`);
    if (!res.ok) return null;
    const parsed = parseValue(githubRestIssueSchema, await res.json());
    return parsed ? toTicket(parsed) : null;
  }

  async create(input: CreateTicketInput): Promise<Ticket> {
    const res = await this.request(`https://api.github.com/repos/${this.repo()}/issues`, {
      method: "POST",
      body: JSON.stringify({ title: input.title, body: input.body ?? "" }),
    });
    if (!res.ok) throw new Error(`GitHub API ${res.status}`);
    const parsed = parseValue(githubRestIssueSchema, await res.json());
    if (!parsed) throw new Error("GitHub issue create returned an unrecognised payload");
    return toTicket(parsed, input.title);
  }

  async update(id: string, input: UpdateTicketInput): Promise<Ticket> {
    const number = id.replace("#", "");
    const res = await this.request(`https://api.github.com/repos/${this.repo()}/issues/${number}`, {
      method: "PATCH",
      body: JSON.stringify({ title: input.title, body: input.body }),
    });
    if (!res.ok) throw new Error(`GitHub API ${res.status}`);
    return (await this.get(id)) ?? { id, title: input.title ?? id, provider: "github-issues" };
  }
}
