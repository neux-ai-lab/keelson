// Builders for the three ticket-level asks. Each option's command is the literal
// re-invocation, so the agent never has to compose flags itself.
import type { Ticket } from "@/core/models.ts";
import type { DiscoveryResult } from "@/core/workflow/tickets.ts";
import type { Decision, DecisionContext, DecisionOption } from "@/core/workflow/decisions.ts";
import { commandWithBase, makeDecision } from "@/core/workflow/decisions.ts";
import { shellQuote } from "@/core/shell.ts";

/** Quote only when needed — `#42` would otherwise be a shell comment. */
export function quoteId(id: string): string {
  if (/^[A-Za-z0-9_.\-/]+$/.test(id)) return id;
  return /[$`\\!]/.test(id) ? shellQuote(id) : JSON.stringify(id);
}

function attachOption(ticket: Ticket, c: DecisionContext): DecisionOption {
  return {
    id: `ticket:${ticket.id}`,
    label: `Use ${ticket.id} — ${ticket.title}`,
    command: commandWithBase(c, `--ticket ${quoteId(ticket.id)} --yes`),
  };
}

function namedTicketOption(c: DecisionContext): DecisionOption {
  return {
    id: "named-ticket",
    label: "Attach a ticket the user names",
    command: commandWithBase(c, '--ticket "<TICKET_ID>" --yes'),
    placeholder: "TICKET_ID",
  };
}

function anonymousOption(c: DecisionContext): DecisionOption {
  return {
    id: "no-ticket",
    label: `Open the ${c.crShort} with no ticket`,
    command: commandWithBase(c, "--no-ticket --yes"),
  };
}

function createTicketOption(c: DecisionContext): DecisionOption {
  return {
    id: "create-ticket",
    label: "Create a ticket from this diff and attach it",
    command: commandWithBase(c, "--create-ticket --yes"),
  };
}

export function decideTicketCandidates(tickets: Ticket[], c: DecisionContext): Decision {
  return makeDecision({
    kind: "ticket-candidates",
    question: `Which ticket should this ${c.crShort} belong to?`,
    detected: c.detected,
    options: [
      ...tickets.map((t) => attachOption(t, c)),
      namedTicketOption(c),
      anonymousOption(c),
    ],
  });
}

export function decideTicketMissing(c: DecisionContext & { canCreateTicket: boolean }): Decision {
  const detected = c.canCreateTicket
    ? c.detected
    : [...c.detected, "- note: this provider cannot create tickets from here"];
  const options = c.canCreateTicket ? [createTicketOption(c)] : [];
  return makeDecision({
    kind: "ticket-missing",
    question: "I could not find a ticket matching this work. How should I proceed?",
    detected,
    options: [...options, anonymousOption(c), namedTicketOption(c)],
  });
}

/**
 * The provider could not be searched, so "no ticket exists" is unknown — never
 * offer to create one here, or a transient outage silently spawns duplicates.
 */
export function decideTicketUnknown(c: DecisionContext & { reason: string }): Decision {
  return makeDecision({
    kind: "ticket-unknown",
    question: "I could not check whether a ticket exists for this work. How should I proceed?",
    detected: [...c.detected, `- reason: ${c.reason}`],
    options: [namedTicketOption(c), anonymousOption(c)],
  });
}

/**
 * Maps a discovery result to the ask it warrants, or null when the result needs
 * no human input. Keeping this here means `pr`, `branch` and `ticket` cannot
 * disagree about when to stop and ask.
 */
export function decisionForDiscovery(
  result: DiscoveryResult,
  c: DecisionContext,
  opts: { canCreateTicket: boolean },
): Decision | null {
  if (result.kind === "candidates") return decideTicketCandidates(result.tickets, c);
  if (result.kind === "unknown") return decideTicketUnknown({ ...c, reason: result.reason });
  if (result.kind === "none") return decideTicketMissing({ ...c, canCreateTicket: opts.canCreateTicket });
  return null;
}
