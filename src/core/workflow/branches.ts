// Branch planning (§14, §33, §34): reuse existing, else create per format.
import type { Branch, Ticket } from "@/core/models.ts";
import { findBranchesForTicket } from "@/core/policies/duplicates.ts";

export function slugify(text: string, maxWords = 6): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .split(/\s+/)
    .slice(0, maxWords)
    .join("-")
    .replace(/-+/g, "-")
    .slice(0, 60)
    .replace(/-$/, "");
}

export type BranchPlan =
  | { action: "reuse"; branch: string; reason: string }
  | { action: "create"; branch: string; reason: string }
  | { action: "ask"; branches: Branch[]; reason: string }
  | { action: "create-no-ticket"; branch: string; reason: string };

export function planBranch(opts: {
  ticket: Ticket | null;
  shouldSkipTicket?: boolean;
  branches: Branch[];
  currentBranch?: string;
  type?: string;
  format?: string;
  slugSource?: string;
}): BranchPlan {
  const format = opts.format ?? "{type}/{ticket}-{slug}";
  if (opts.shouldSkipTicket || !opts.ticket) {
    const slug = slugify(opts.slugSource ?? "work", 4) || "work";
    const branch = `work/${slug}`;
    if (opts.branches.some((b) => b.name === branch)) {
      return { action: "reuse", branch, reason: "branch already exists (no-ticket)" };
    }
    return { action: "create-no-ticket", branch, reason: "explicit no-ticket request honored" };
  }
  const ticket = opts.ticket;
  const existing = findBranchesForTicket(opts.branches, ticket.id);
  const onlyExisting = existing.length === 1 ? existing[0] : undefined;
  if (onlyExisting) {
    const reason = onlyExisting.name === opts.currentBranch
      ? "current branch already matches ticket"
      : `existing branch for ${ticket.id}`;
    return { action: "reuse", branch: onlyExisting.name, reason };
  }
  if (existing.length > 1) {
    return { action: "ask", branches: existing, reason: `multiple branches exist for ${ticket.id}` };
  }
  const type = opts.type ?? "feat";
  const slug = slugify(opts.slugSource ?? ticket.title, 5) || "work";
  const branch = format.replace("{type}", type).replace("{ticket}", ticket.id).replace("{slug}", slug);
  return { action: "create", branch, reason: `no existing branch for ${ticket.id}` };
}
