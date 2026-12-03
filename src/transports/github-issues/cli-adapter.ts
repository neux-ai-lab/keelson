// GitHub Issues over the `gh` CLI.
import type { Capabilities } from "@/core/capabilities.ts";
import { TICKET_READ_CAPABILITIES } from "@/core/capabilities.ts";
import type { CreateTicketInput, Ticket, UpdateTicketInput } from "@/core/models.ts";
import { sh, shellQuote } from "@/core/shell.ts";
import { BaseTransportProvider } from "@/transports/base-provider.ts";
import type { GithubIssuePayload } from "@/transports/schemas.ts";
import { githubIssueListSchema, githubIssueSchema, parseJson } from "@/transports/schemas.ts";

const SEARCH_PAGE_SIZE = 20;

function toTicket(payload: GithubIssuePayload): Ticket {
  return {
    id: `#${payload.number}`,
    title: payload.title,
    url: payload.url,
    provider: "github-issues",
    status: payload.state,
    body: payload.body,
  };
}

export class GitHubIssuesCLIAdapter extends BaseTransportProvider {
  readonly id = "github-issues:cli";
  readonly transport = "cli" as const;
  readonly provider = "github-issues";

  /** `gh issue edit` is not wired, so updates are not promised. */
  override capabilities(): Capabilities {
    return { ...TICKET_READ_CAPABILITIES, canCreateTicket: true };
  }

  async search(query: string): Promise<Ticket[]> {
    const raw = sh(
      `gh issue list --search ${shellQuote(query)} --json number,title,url --limit ${SEARCH_PAGE_SIZE}`,
      { shouldSilenceStderr: true },
    );
    return (parseJson(githubIssueListSchema, raw) ?? []).map(toTicket);
  }

  async get(id: string): Promise<Ticket | null> {
    try {
      const number = id.replace("#", "");
      const raw = sh(`gh issue view ${shellQuote(number)} --json number,title,url,body,state`, {
        shouldSilenceStderr: true,
      });
      const payload = parseJson(githubIssueSchema, raw);
      return payload ? toTicket(payload) : null;
    } catch {
      return null;
    }
  }

  async create(input: CreateTicketInput): Promise<Ticket> {
    // `gh issue create` prints the issue URL, not JSON.
    const raw = sh(
      `gh issue create --title ${shellQuote(input.title)} --body ${shellQuote(input.body ?? "")}`,
      { shouldSilenceStderr: true },
    );
    const number = raw.match(/\/issues\/(\d+)/)?.[1];
    // Without a number there is no usable id, and a URL in its place would end up
    // inside the PR body as `Closes https://…`. Fail loudly instead.
    if (!number) throw new Error(`could not read the new issue number from: ${raw.trim() || "(no output)"}`);
    return {
      id: `#${number}`,
      title: input.title,
      url: raw.trim() || undefined,
      provider: "github-issues",
    };
  }

  async update(_id: string, _input: UpdateTicketInput): Promise<Ticket> {
    throw new Error("gh issue edit not wired in MVP — use the gh CLI directly");
  }
}
