// Linear over the `linear` CLI.
import type { CreateTicketInput, Ticket, UpdateTicketInput } from "@/core/models.ts";
import { sh, shellQuote } from "@/core/shell.ts";
import { BaseTransportProvider } from "@/transports/base-provider.ts";
import type { LinearIssuePayload } from "@/transports/schemas.ts";
import { linearIssueListSchema, linearIssueSchema, parseJson } from "@/transports/schemas.ts";

function toTicket(payload: LinearIssuePayload, fallbackId?: string): Ticket {
  return {
    // `identifier` (AUTH-421) is the key branches and magic words use; `id` is a UUID.
    id: payload.identifier || payload.id || fallbackId || "",
    title: payload.title ?? payload.id,
    url: payload.url,
    provider: "linear",
    status: payload.status,
    body: payload.description,
  };
}

export class LinearCLIAdapter extends BaseTransportProvider {
  readonly id = "linear:cli";
  readonly transport = "cli" as const;
  readonly provider = "linear";

  async search(query: string): Promise<Ticket[]> {
    // No `|| echo '[]'`: a failed search must throw, or it reads as "no ticket exists"
    // and the caller offers to create a duplicate.
    const raw = sh(`linear issue list --query ${shellQuote(query)} --json`, {
      shouldSilenceStderr: true,
    });
    return (parseJson(linearIssueListSchema, raw) ?? []).map((issue) => toTicket(issue));
  }

  async get(id: string): Promise<Ticket | null> {
    try {
      const raw = sh(`linear issue view ${shellQuote(id)} --json`, { shouldSilenceStderr: true });
      const payload = parseJson(linearIssueSchema, raw);
      return payload ? toTicket(payload, id) : null;
    } catch {
      return null;
    }
  }

  async create(input: CreateTicketInput): Promise<Ticket> {
    const bodyArg = input.body ? `--body ${shellQuote(input.body)}` : "";
    const raw = sh(`linear issue create --title ${shellQuote(input.title)} ${bodyArg} --json`, {
      shouldSilenceStderr: true,
    });
    const payload = parseJson(linearIssueSchema, raw);
    if (!payload) throw new Error("linear issue create returned an unrecognised payload");
    return { ...toTicket(payload), title: payload.title ?? input.title };
  }

  async update(id: string, input: UpdateTicketInput): Promise<Ticket> {
    const titleArg = input.title ? `--title ${shellQuote(input.title)}` : "";
    sh(`linear issue update ${shellQuote(id)} ${titleArg}`, { shouldSilenceStderr: true });
    return (await this.get(id)) ?? { id, title: input.title ?? id, provider: "linear" };
  }
}
