// Ticket discovery (§13, §32, §33, §34): never duplicate on strong match, ask when ambiguous.
import type { Ticket } from "@/core/models.ts";
import { strongTicketMatches } from "@/core/policies/duplicates.ts";
import { ticketIdFromBranch } from "@/core/discovery/git.ts";

export interface DiscoverySignals {
  query?: string;
  branch?: string;
  commits?: string[];
  diffSummary?: string;
  explicitTicket?: string;
  shouldSkipTicket?: boolean;
  /**
   * False when the provider could not be consulted at all (no adapter for the
   * transport, binary missing, request failed). Defaults to true so existing
   * callers keep their meaning.
   */
  hasSearched?: boolean;
  /** Why the provider could not be consulted, surfaced in the resulting decision. */
  searchFailureReason?: string;
  /**
   * True when `available` came back ranked by the provider's own search. Those
   * results are never auto-used: the local scorer only looks at ticket titles and
   * needs ~75% word overlap, so a diff-derived query would discard real matches.
   * Ranked results therefore always go to the human.
   */
  isProviderRanked?: boolean;
  available: Ticket[];
}

export type DiscoveryResult =
  | { kind: "explicit"; ticket: Ticket }
  | { kind: "matched"; ticket: Ticket; score: "strong" }
  | { kind: "candidates"; tickets: Ticket[] }
  | { kind: "none" }
  | { kind: "unknown"; reason: string }
  | { kind: "no-ticket" };

const MAX_CANDIDATES = 5;

export function discoverTicket(s: DiscoverySignals): DiscoveryResult {
  if (s.shouldSkipTicket) return { kind: "no-ticket" };
  const byId = new Map(s.available.map((t) => [t.id.toLowerCase(), t]));

  if (s.explicitTicket) {
    const known = byId.get(s.explicitTicket.toLowerCase());
    if (known) return { kind: "explicit", ticket: known };
    // Explicit but unverified: synthesize a reference so callers can warn and proceed.
    return {
      kind: "explicit",
      ticket: { id: s.explicitTicket, title: s.explicitTicket, provider: "generic" },
    };
  }

  // A ticket id encoded in the branch is id-grade evidence — but only once it has
  // been confirmed to exist, which is what its presence in `available` means.
  if (s.branch) {
    const id = ticketIdFromBranch(s.branch);
    const known = id ? byId.get(id.toLowerCase()) : undefined;
    if (known) return { kind: "matched", ticket: known, score: "strong" };
  }

  // "Nothing found" and "could not look" must never be confused: only the first
  // one justifies offering to create a ticket.
  if (s.hasSearched === false) {
    return { kind: "unknown", reason: s.searchFailureReason ?? "the ticket provider could not be searched" };
  }

  if (s.isProviderRanked) {
    if (s.available.length === 0) return { kind: "none" };
    return { kind: "candidates", tickets: s.available.slice(0, MAX_CANDIDATES) };
  }

  const query = [s.query ?? "", ...(s.commits ?? []), s.diffSummary ?? ""].join("\n").trim();
  if (!query) {
    if (s.available.length === 0) return { kind: "none" };
    return { kind: "candidates", tickets: s.available.slice(0, MAX_CANDIDATES) };
  }
  const strong = strongTicketMatches(s.available, query);
  const onlyStrong = strong.length === 1 ? strong[0] : undefined;
  if (onlyStrong) return { kind: "matched", ticket: onlyStrong, score: "strong" };
  if (strong.length > 1) return { kind: "candidates", tickets: strong.slice(0, MAX_CANDIDATES) };
  return { kind: "none" };
}
