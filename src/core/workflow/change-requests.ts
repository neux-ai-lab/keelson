// Change-request planning (§15, §30, §31): reuse existing PR/MR, else create with correct base.
import type { Branch, ChangeRequest, Ticket } from "@/core/models.ts";
import { findCRForBranch, findCRsForTicket } from "@/core/policies/duplicates.ts";
import type { Decision, DecisionContext } from "@/core/workflow/decisions.ts";
import { commandWithBase, makeDecision, quoteArg } from "@/core/workflow/decisions.ts";
import type { LinkStyle } from "@/core/workflow/ticket-links.ts";
import { ticketLinkLine } from "@/core/workflow/ticket-links.ts";
import { changedFileLines, commitLines } from "@/core/workflow/work-summary.ts";

export type CRComposer = (input: { ticket: Ticket | null; base: string; linkLine: string | null }) => {
  title: string;
  body: string;
};

export type CRPlan =
  | { action: "reuse"; cr: ChangeRequest; reason: string }
  | { action: "create"; base: string; reason: string; title: string; body: string }
  | { action: "ask"; crs: ChangeRequest[]; reason: string; decision: Decision };

/** Marks a re-invocation that already answered the cr-siblings ask. */
export const SIBLINGS_RESOLVED_FLAG = "--allow-siblings";

/** Used when a caller plans headlessly and has no CLI invocation to offer. */
const DEFAULT_CONTEXT: Omit<DecisionContext, "base"> = {
  baseCommand: "keelson pr",
  detected: [],
  crShort: "PR",
};

export function titleFromDiff(ticket: Ticket | null, files: string[]): string {
  const scope = files.slice(0, 2).join(", ");
  if (ticket) return `${ticket.id}: ${ticket.title}`;
  if (files.length > 0) return `Update ${scope}`;
  return "Update";
}

/**
 * The link line is computed once, by core, and passed in — the git providers must
 * not append one of their own or every linked PR body says "Closes" twice.
 */
export function bodyFromDiff(opts: {
  linkLine: string | null;
  files: string[];
  commits: string[];
  base: string;
}): string {
  const lines: string[] = [];
  if (opts.linkLine) lines.push(opts.linkLine);
  lines.push(`Base: ${opts.base}`, "");

  const commits = commitLines(opts.commits);
  if (commits.length > 0) lines.push(...commits, "");

  const changed = changedFileLines(opts.files);
  if (changed.length > 0) lines.push(...changed);

  return lines.join("\n").trim() + "\n";
}

/**
 * The ticket already has open CRs on other branches. "Continue one of them" is not
 * something this command can do (that is a checkout), so the actionable choices are:
 * open another CR, or stack this branch on top of one of them.
 */
export function decideCRSiblings(opts: {
  ticketId: string;
  siblings: ChangeRequest[];
  context: DecisionContext;
}): Decision {
  const { ticketId, siblings, context } = opts;
  const noun = context.crShort;
  return makeDecision({
    kind: "cr-siblings",
    question: `${ticketId} already has ${siblings.length} open ${noun}${siblings.length === 1 ? "" : "s"} on other branches. How should this one relate to them?`,
    detected: [
      ...context.detected,
      ...siblings.map((c) => `- open ${noun}: ${c.id} ${c.head} — ${c.title}`),
    ],
    options: [
      {
        id: "new-cr",
        label: `Open a separate ${noun} for ${ticketId} (base: ${context.base})`,
        command: commandWithBase(context, `${SIBLINGS_RESOLVED_FLAG} --yes`),
        isRecommended: true,
      },
      ...siblings.map((c) => ({
        id: `cr:${c.id}`,
        label: `Stack this ${noun} on top of ${c.id} (base: ${c.head})`,
        command: `${context.baseCommand} --base ${quoteArg(c.head)} ${SIBLINGS_RESOLVED_FLAG} --yes`,
      })),
      {
        id: "inspect",
        label: `Inspect the existing ${noun}s first`,
        command: "keelson stack status",
      },
    ],
  });
}

export function planChangeRequest(opts: {
  branch: string;
  ticket: Ticket | null;
  allCRs: ChangeRequest[];
  branches?: Branch[];
  defaultBase?: string;
  /** A base the human chose (`--base`); it wins over the prefix heuristic. */
  explicitBase?: string;
  /**
   * True when re-invoked from a cr-siblings option (`--allow-siblings`). Without
   * it the same ask would be returned again and the decision could never be enacted.
   */
  hasResolvedSiblings?: boolean;
  files?: string[];
  commits?: string[];
  linkStyle?: LinkStyle;
  decisionContext?: Omit<DecisionContext, "base">;
  /** Title/body composer (templates, conventions); defaults to the plain diff summary. */
  compose?: CRComposer;
}): CRPlan {
  const { branch, ticket, allCRs } = opts;
  const existing = findCRForBranch(allCRs, branch);
  if (existing) return { action: "reuse", cr: existing, reason: `branch ${branch} already has ${existing.id}` };

  const base = opts.explicitBase ?? detectBase(opts.branch, allCRs, opts.defaultBase ?? "main");
  const files = opts.files ?? [];
  const commits = opts.commits ?? [];
  const context: DecisionContext = { ...(opts.decisionContext ?? DEFAULT_CONTEXT), base };

  if (ticket && !opts.hasResolvedSiblings) {
    const siblings = findCRsForTicket(allCRs, ticket.id).filter((c) => c.head !== branch && (c.state === "open" || c.state === "draft"));
    if (siblings.length >= 1) {
      // Ambiguous: separate CR for the same ticket, or stack on one? Ask (§15).
      return {
        action: "ask",
        crs: siblings,
        reason: `${ticket.id} already has ${siblings.length} open ${context.crShort}${siblings.length === 1 ? "" : "s"}`,
        decision: decideCRSiblings({ ticketId: ticket.id, siblings, context }),
      };
    }
  }

  const linkLine = ticketLinkLine(ticket, opts.linkStyle ?? "reference");
  const composed = opts.compose
    ? opts.compose({ ticket, base, linkLine })
    : { title: titleFromDiff(ticket, files), body: bodyFromDiff({ linkLine, files, commits, base }) };
  return { action: "create", base, reason: `no existing ${context.crShort} for ${branch}`, ...composed };
}

export function detectBase(branch: string, allCRs: ChangeRequest[], defaultBase: string): string {
  // If another CR's head equals a prefix/parent of this branch, use it (stack); else default.
  // Heuristic: longest head that is a prefix of branch, or explicit stack metadata handled by caller.
  let best: ChangeRequest | null = null;
  for (const cr of allCRs) {
    if (branch.startsWith(cr.head + "-") || branch.startsWith(cr.head + "/")) {
      if (!best || cr.head.length > best.head.length) best = cr;
    }
  }
  return best ? best.head : defaultBase;
}
