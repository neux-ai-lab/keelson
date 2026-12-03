// Duplicate prevention (§15, §30, §31, §43).
import type { Branch, ChangeRequest, Ticket } from "@/core/models.ts";

/**
 * True when `text` mentions `ticketId` as a whole id: `AUTH-42` must not match
 * `AUTH-421`, nor `#4` match `#42`.
 */
export function mentionsTicketId(text: string, ticketId: string): boolean {
  const escaped = ticketId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?![0-9])`, "i").test(text);
}

export function findBranchesForTicket(branches: Branch[], ticketId: string): Branch[] {
  const needle = ticketId.toLowerCase();
  return branches.filter(
    (b) => mentionsTicketId(b.name, ticketId) || (b.ticketId ?? "").toLowerCase() === needle,
  );
}

export function findCRForBranch(crs: ChangeRequest[], branch: string): ChangeRequest | null {
  return crs.find((c) => c.head === branch) ?? null;
}

export function findCRsForTicket(crs: ChangeRequest[], ticketId: string): ChangeRequest[] {
  const needle = ticketId.toLowerCase();
  return crs.filter(
    (c) =>
      c.ticketIds.some((t) => t.toLowerCase() === needle) ||
      mentionsTicketId(c.title, ticketId) ||
      mentionsTicketId(c.body ?? "", ticketId),
  );
}

export function scoreTicketMatch(ticket: Ticket, query: string): number {
  const q = query.toLowerCase();
  const id = ticket.id.toLowerCase();
  const title = ticket.title.toLowerCase();
  if (q === id) return 1;
  // Whole-id mention only: a raw substring check let `#4` match a query that says `#42`.
  if (mentionsTicketId(q, ticket.id) || id.includes(q)) return 0.9;
  const words = q.split(/\s+/).filter((w) => w.length > 2);
  let hits = 0;
  for (const w of words) if (title.includes(w)) hits++;
  return words.length === 0 ? 0 : (hits / words.length) * 0.8;
}

export function strongTicketMatches(tickets: Ticket[], query: string, threshold = 0.6): Ticket[] {
  return tickets
    .map((t) => ({ t, s: scoreTicketMatch(t, query) }))
    .filter((x) => x.s >= threshold)
    .sort((a, b) => b.s - a.s)
    .map((x) => x.t);
}
