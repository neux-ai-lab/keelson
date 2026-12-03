// Creating a ticket from the working diff, on explicit request only.
//
// This is the first place in the codebase where `capabilities` gates behavior
// rather than being displayed: offering to create a ticket the provider cannot
// create would hand the human a choice that fails when taken.
import type { Ctx } from "@/cli/context.ts";
import type { CreateTicketInput, Ticket } from "@/core/models.ts";
import { draftTicketFromWork } from "@/core/workflow/ticket-drafts.ts";
import type { WorkSignals } from "@/core/workflow/work-signals.ts";
import { getTicketProvider } from "@/providers/types.ts";

export type CreateOutcome =
  | { status: "created"; ticket: Ticket }
  | { status: "blocked"; reason: string }
  | { status: "plan"; draft: CreateTicketInput }
  | { status: "failed"; reason: string };

export async function createTicketFromWork(
  ctx: Ctx,
  signals: WorkSignals,
  opts: { hasYes: boolean },
): Promise<CreateOutcome> {
  const providerId = ctx.config.provider ?? "generic";
  const provider = getTicketProvider(providerId, ctx.selectedTransport);
  if (!provider) {
    return { status: "blocked", reason: `provider "${providerId}" could not be resolved` };
  }
  if (!provider.capabilities().canCreateTicket) {
    return {
      status: "blocked",
      reason: `provider "${providerId}" cannot create tickets over "${ctx.selectedTransport}"`,
    };
  }

  const draft = draftTicketFromWork(signals);
  // `--json` is a format, not an authorization: only `--yes` creates.
  if (!opts.hasYes) return { status: "plan", draft };

  try {
    return { status: "created", ticket: await provider.create(draft) };
  } catch (error) {
    return { status: "failed", reason: error instanceof Error ? error.message : String(error) };
  }
}
