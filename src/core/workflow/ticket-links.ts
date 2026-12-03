// How a change request references its ticket, per provider × git host.
//
// This exists because "Closes <ID>" is not universal: it auto-closes GitHub and
// GitLab issues, works for Linear only through their GitHub integration, and does
// nothing in Jira (which closes via Smart Commits / workflow transitions, not PR
// bodies). Emitting "Closes PROJ-123" there is a promise the tool cannot keep.
import type { GitHostId, ProviderId, Ticket } from "@/core/models.ts";

export type LinkStyle =
  | "github-closes"
  | "gitlab-closes"
  | "linear-magic"
  | "jira-key"
  | "reference";

const NUMERIC_ID = /^#?\d+$/;

export function linkStyleFor(opts: { provider: ProviderId; host: GitHostId }): LinkStyle {
  const { provider, host } = opts;
  if (provider === "jira") return "jira-key";
  if (provider === "linear") return host === "github" ? "linear-magic" : "reference";
  if (provider === "github-issues") return host === "github" ? "github-closes" : "reference";
  // A numeric id on its own host closes natively, whatever the provider is called.
  if (host === "gitlab") return "gitlab-closes";
  return "reference";
}

/** The link line for a CR body, or null when there is no ticket to link. */
export function ticketLinkLine(ticket: Ticket | null, style: LinkStyle): string | null {
  if (!ticket) return null;
  const suffix = ticket.url ? ` (${ticket.url})` : "";

  if (style === "github-closes" || style === "gitlab-closes") {
    // Only a numeric reference auto-closes; a key would just be dead text.
    if (NUMERIC_ID.test(ticket.id)) return `Closes ${normalizeNumeric(ticket.id)}`;
    return `Refs ${ticket.id}${suffix}`;
  }
  if (style === "linear-magic") return `Closes ${ticket.id}${suffix}`;
  if (style === "jira-key") return `Relates to ${ticket.id}${suffix}`;
  return `Refs ${ticket.id}${suffix}`;
}

function normalizeNumeric(id: string): string {
  return id.startsWith("#") ? id : `#${id}`;
}
