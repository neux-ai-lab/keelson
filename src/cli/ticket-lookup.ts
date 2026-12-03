// Asking the ticket provider what exists. Shared by `pr`, `branch` and `ticket`
// so the degraded-provider policy cannot diverge between them.
//
// The rule that matters: this never throws and never returns an empty list
// silently. "Found nothing" and "could not look" are different answers, and only
// the first one justifies offering to create a ticket.
import type { Ctx } from "@/cli/context.ts";
import { branchTicketRef } from "@/core/discovery/git.ts";
import type { Ticket } from "@/core/models.ts";
import type { DiscoveryResult } from "@/core/workflow/tickets.ts";
import type { WorkSignals } from "@/core/workflow/work-signals.ts";
import { searchQueryFor } from "@/core/workflow/work-signals.ts";
import { getTicketProvider, hasTicketProviderFor } from "@/providers/types.ts";

export interface TicketLookup {
  tickets: Ticket[];
  query: string;
  hasSearched: boolean;
  searchFailureReason?: string;
  isProviderRanked: boolean;
  canCreateTicket: boolean;
  /** False when `--ticket <id>` named something the provider does not know. */
  isTicketVerified: boolean;
  warnings: string[];
  /**
   * A branch-encoded id the provider looked up and confirmed does NOT exist
   * (`fix/UTF-8-decoding` → `UTF-8`). It must not be attached as a ticket.
   */
  rejectedBranchTicket?: string;
}

export interface LookupOptions {
  explicitTicket?: string;
  /** What the human typed; searched instead of the diff-derived query. */
  query?: string;
  shouldSkipTicket?: boolean;
}

function skipped(): TicketLookup {
  return {
    tickets: [], query: "", hasSearched: false, isProviderRanked: false,
    canCreateTicket: false, isTicketVerified: true, warnings: [],
  };
}

function unsearchable(reason: string, warnings: string[]): TicketLookup {
  return {
    tickets: [], query: "", hasSearched: false, searchFailureReason: reason,
    isProviderRanked: false, canCreateTicket: false, isTicketVerified: true, warnings,
  };
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function lookupTickets(
  ctx: Ctx,
  signals: WorkSignals,
  opts: LookupOptions = {},
): Promise<TicketLookup> {
  // Deliberately not searching is not a failure, so it carries no warning.
  if (opts.shouldSkipTicket) return skipped();

  const providerId = ctx.config.provider ?? "generic";
  const transport = ctx.selectedTransport;

  if (!hasTicketProviderFor(providerId, transport)) {
    const reason = `no ${providerId} adapter for transport "${transport}"`;
    return unsearchable(reason, [
      `${reason} — tickets were not searched. Try --transport cli, or run keelson doctor.`,
    ]);
  }

  const provider = getTicketProvider(providerId, transport);
  if (!provider) {
    const reason = `provider "${providerId}" could not be resolved`;
    return unsearchable(reason, [reason]);
  }

  const caps = provider.capabilities();
  const canCreateTicket = caps.canCreateTicket;

  if (!caps.canFindTickets) {
    const reason = `provider "${providerId}" cannot search tickets over "${transport}"`;
    const lookup = unsearchable(reason, [reason]);
    return { ...lookup, canCreateTicket };
  }

  // An id the human typed: verify it to recover the real title, but proceed either
  // way — failing here would break every flow that references an external system.
  if (opts.explicitTicket) {
    const id = opts.explicitTicket;
    if (!caps.canGetTicket) {
      return {
        tickets: [], query: id, hasSearched: true, isProviderRanked: false,
        canCreateTicket, isTicketVerified: false,
        warnings: [`ticket ${id} could not be verified: provider cannot fetch single tickets`],
      };
    }
    try {
      const found = await provider.get(id);
      if (found) {
        return {
          tickets: [found], query: id, hasSearched: true, isProviderRanked: false,
          canCreateTicket, isTicketVerified: true, warnings: [],
        };
      }
      return {
        tickets: [], query: id, hasSearched: true, isProviderRanked: false,
        canCreateTicket, isTicketVerified: false,
        warnings: [`ticket ${id} was not found in ${providerId}; using it as given`],
      };
    } catch (error) {
      return {
        tickets: [], query: id, hasSearched: true, isProviderRanked: false,
        canCreateTicket, isTicketVerified: false,
        warnings: [`ticket ${id} could not be verified: ${describeError(error)}`],
      };
    }
  }

  const query = opts.query || searchQueryFor(signals);

  // A branch-encoded id is an exact lookup, which beats any text search. It also
  // verifies an id guessed from a bare number (`fix/42-…` could be a year).
  const fromBranch = branchTicketRef(signals.branch);
  // `generic` is local-only tracking: a miss there proves nothing about the id.
  const canRejectBranchId = providerId !== "generic";
  let rejectedBranchTicket: string | undefined;
  if (fromBranch && caps.canGetTicket) {
    try {
      const found = await provider.get(fromBranch.id);
      if (found) {
        return {
          tickets: [found], query, hasSearched: true, isProviderRanked: false,
          canCreateTicket, isTicketVerified: true, warnings: [],
        };
      }
      if (canRejectBranchId) rejectedBranchTicket = fromBranch.id;
    } catch {
      // Fall through to the text search rather than failing the whole command.
    }
  }

  if (!query) {
    return {
      tickets: [], query, hasSearched: true, isProviderRanked: false,
      canCreateTicket, isTicketVerified: true, warnings: [], rejectedBranchTicket,
    };
  }

  try {
    const tickets = await provider.search(query);
    return {
      tickets, query, hasSearched: true, isProviderRanked: true,
      canCreateTicket, isTicketVerified: true, warnings: [], rejectedBranchTicket,
    };
  } catch (error) {
    const reason = `ticket search failed: ${describeError(error)}`;
    const lookup = unsearchable(reason, [reason]);
    return { ...lookup, query, canCreateTicket, rejectedBranchTicket };
  }
}

/**
 * The ticket to attach, given a discovery result. A branch-derived id is only
 * trusted when it is certain (a provider key or an explicit `#N`): an id guessed
 * from a bare leading number must have been verified, or it is not used at all.
 */
export function resolveTicketRef(
  result: DiscoveryResult,
  ctx: Ctx,
  opts: { shouldSkipTicket?: boolean; rejectedBranchTicket?: string } = {},
): Ticket | null {
  if (opts.shouldSkipTicket) return null;
  if (result.kind === "explicit" || result.kind === "matched") return result.ticket;

  const fromBranch = ctx.branch ? branchTicketRef(ctx.branch) : null;
  if (fromBranch?.isCertain && fromBranch.id !== opts.rejectedBranchTicket) {
    return { id: fromBranch.id, title: fromBranch.id, provider: ctx.config.provider ?? "generic" };
  }
  return null;
}
