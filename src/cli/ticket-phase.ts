// Deciding which ticket a change request belongs to.
//
// Either it resolves to a ticket (possibly none, when the human asked for an
// anonymous CR), or it settles the command — because a human must choose, or
// because creating the ticket failed and continuing would produce a CR nobody
// asked for.
import { EXIT_ASK, EXIT_FAILED } from "@/cli/exit-codes.ts";
import type { CommandOutcome, TicketSource } from "@/cli/pr-output.ts";
import { makeOutcome } from "@/cli/pr-output.ts";
import type { Ctx } from "@/cli/context.ts";
import { createTicketFromWork } from "@/cli/ticket-creation.ts";
import type { TicketLookup } from "@/cli/ticket-lookup.ts";
import { resolveTicketRef } from "@/cli/ticket-lookup.ts";
import type { Ticket } from "@/core/models.ts";
import type { DecisionContext } from "@/core/workflow/decisions.ts";
import { commandWithBase, renderDecision } from "@/core/workflow/decisions.ts";
import { decideTicketMissing, decisionForDiscovery } from "@/core/workflow/ticket-decisions.ts";
import type { DiscoveryResult } from "@/core/workflow/tickets.ts";
import type { WorkSignals } from "@/core/workflow/work-signals.ts";

export type TicketPhase =
  | { status: "resolved"; ticket: Ticket | null; ticketSource: TicketSource; ticketCreated: Ticket | null }
  | { status: "settled"; outcome: CommandOutcome; prose: string[] };

export interface TicketPhaseInput {
  command: string;
  ctx: Ctx;
  signals: WorkSignals;
  discovery: DiscoveryResult;
  lookup: TicketLookup;
  context: DecisionContext;
  /** Display noun of the change request, e.g. "Pull Request". */
  noun: string;
  shouldSkipTicket: boolean;
  shouldCreateTicket: boolean;
  hasYes: boolean;
}

function sourceFor(discovery: DiscoveryResult, ticket: Ticket | null): TicketSource {
  if (!ticket) return "none";
  if (discovery.kind === "explicit") return "explicit";
  if (discovery.kind === "matched") return "matched";
  return "branch";
}

function settleWithDecision(
  input: TicketPhaseInput,
  decision: ReturnType<typeof decideTicketMissing>,
  warnings: string[],
): TicketPhase {
  return {
    status: "settled",
    outcome: makeOutcome({ command: input.command, status: "ask", exitCode: EXIT_ASK, decision, warnings }),
    prose: [renderDecision(decision)],
  };
}

export async function runTicketPhase(input: TicketPhaseInput): Promise<TicketPhase> {
  const { ctx, discovery, lookup, context, shouldSkipTicket, shouldCreateTicket } = input;
  const warnings = [...lookup.warnings];
  const ticket = resolveTicketRef(discovery, ctx, {
    shouldSkipTicket,
    rejectedBranchTicket: lookup.rejectedBranchTicket,
  });

  if (ticket || shouldSkipTicket) {
    return { status: "resolved", ticket, ticketSource: sourceFor(discovery, ticket), ticketCreated: null };
  }

  if (!shouldCreateTicket) {
    const decision = decisionForDiscovery(discovery, context, { canCreateTicket: lookup.canCreateTicket });
    if (decision) return settleWithDecision(input, decision, warnings);
    return { status: "resolved", ticket: null, ticketSource: "none", ticketCreated: null };
  }

  const created = await createTicketFromWork(ctx, input.signals, { hasYes: input.hasYes });

  if (created.status === "blocked") {
    const decision = decideTicketMissing({ ...context, canCreateTicket: false });
    return settleWithDecision(input, decision, [...warnings, created.reason]);
  }
  if (created.status === "plan") {
    return {
      status: "settled",
      outcome: makeOutcome({ command: input.command, status: "plan", warnings }),
      prose: [
        `Plan: create ticket "${created.draft.title}"`,
        `Then create ${input.noun} ${ctx.branch} → ${context.base}`,
        "Re-run with --yes to apply.",
      ],
    };
  }
  if (created.status === "failed") {
    // Abort rather than silently opening an anonymous CR the human did not choose:
    // a failed ticket is cheap to retry, a stray CR is not.
    return {
      status: "settled",
      outcome: makeOutcome({
        command: input.command,
        status: "error",
        exitCode: EXIT_FAILED,
        warnings: [...warnings, `ticket creation failed: ${created.reason}`],
      }),
      prose: [
        `No ${input.noun} was created. To proceed without a ticket:`,
        `  ${commandWithBase(context, "--no-ticket --yes")}`,
      ],
    };
  }

  return {
    status: "resolved",
    ticket: created.ticket,
    ticketSource: "created",
    ticketCreated: created.ticket,
  };
}
