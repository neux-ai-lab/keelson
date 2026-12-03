// Jira over the `jira`/`acli` CLI. Output is plain text, so parsing is line-based.
import type { CreateTicketInput, Ticket, UpdateTicketInput } from "@/core/models.ts";
import { sh, shellQuote } from "@/core/shell.ts";
import { BaseTransportProvider } from "@/transports/base-provider.ts";

/** `KEY-123  Summary text` as printed by `--plain`. */
const PLAIN_ROW_PATTERN = /([A-Z]+-\d+)\s+(.*)/;

export class JiraCLIAdapter extends BaseTransportProvider {
  readonly id = "jira:cli";
  readonly transport = "cli" as const;
  readonly provider = "jira";

  async search(query: string): Promise<Ticket[]> {
    // Failures propagate: swallowing them reads as "no ticket exists", and the
    // caller then offers to create a duplicate.
    const raw = sh(`jira issue list --plain -q ${shellQuote(query)}`, {
      shouldSilenceStderr: true,
    });
    return raw.split("\n").flatMap((line) => {
      // Header and blank lines carry no key; they are not tickets.
      const match = line.match(PLAIN_ROW_PATTERN);
      return match?.[1] ? [{ id: match[1], title: (match[2] ?? "").trim() || match[1], provider: "jira" }] : [];
    });
  }

  async get(id: string): Promise<Ticket | null> {
    try {
      const raw = sh(`jira issue view ${shellQuote(id)} --plain`, { shouldSilenceStderr: true });
      return { id, title: raw.split("\n")[0] ?? id, provider: "jira", body: raw };
    } catch {
      return null;
    }
  }

  async create(input: CreateTicketInput): Promise<Ticket> {
    const bodyArg = input.body ? `--body ${shellQuote(input.body)}` : "";
    const raw = sh(`jira issue create --no-input --title ${shellQuote(input.title)} ${bodyArg}`, {
      shouldSilenceStderr: true,
    });
    return { id: raw.match(/([A-Z]+-\d+)/)?.[1] ?? raw.trim(), title: input.title, provider: "jira" };
  }

  async update(id: string, input: UpdateTicketInput): Promise<Ticket> {
    const titleArg = input.title ? `--title ${shellQuote(input.title)}` : "";
    sh(`jira issue edit ${shellQuote(id)} --no-input ${titleArg}`, { shouldSilenceStderr: true });
    return (await this.get(id)) ?? { id, title: input.title ?? id, provider: "jira" };
  }
}
