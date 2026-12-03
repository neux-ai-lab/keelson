// `branch` — reuse or create the branch for the current work.
//
// Shares the ticket-resolution path with `pr`, so the two commands can never
// disagree about which ticket the work belongs to.
import type { GlobalFlags } from "@/cli/args.ts";
import { flag, hasFlag, out, outJson } from "@/cli/args.ts";
import { loadCtx } from "@/cli/context.ts";
import { EXIT_ASK, EXIT_USAGE } from "@/cli/exit-codes.ts";
import { positionalArgs, reinvocationPrefix } from "@/cli/invocation.ts";
import { lookupTickets, resolveTicketRef } from "@/cli/ticket-lookup.ts";
import { collectWorkSignals } from "@/cli/work-signals-git.ts";
import { sh, shellQuote } from "@/core/shell.ts";
import { planBranch } from "@/core/workflow/branches.ts";
import type { DecisionContext } from "@/core/workflow/decisions.ts";
import { renderDecision } from "@/core/workflow/decisions.ts";
import { decisionForDiscovery } from "@/core/workflow/ticket-decisions.ts";
import { discoverTicket } from "@/core/workflow/tickets.ts";
import { diffSummaryLines } from "@/core/workflow/work-signals.ts";
import { gitProviderFor } from "@/git/providers.ts";

const TICKET_ID_SHAPE = /^[A-Z]+-\d+$|^#\d+$|^T-/;

export async function cmdBranch(globals: GlobalFlags, rest: string[]): Promise<void> {
  const ctx = loadCtx(globals);
  const git = gitProviderFor(ctx.git.name);
  const explicitTicket = flag(rest, "--ticket");
  const shouldSkipTicket = hasFlag(rest, "--no-ticket");
  const type = flag(rest, "--type") ?? "feat";
  const isDryRun = hasFlag(rest, "--dry-run");

  if (explicitTicket && shouldSkipTicket) {
    out(globals, "--ticket and --no-ticket are mutually exclusive");
    process.exitCode = EXIT_USAGE;
    return;
  }

  let branches: Awaited<ReturnType<typeof git.listBranches>> = [];
  try {
    branches = await git.listBranches(ctx.cwd);
  } catch {
    branches = [];
  }

  const base = ctx.config.repository?.defaultBase ?? "main";
  const signals = collectWorkSignals({ cwd: ctx.cwd, branch: ctx.branch, base });
  // Only positional args form the query: `rest.join(" ")` used to feed flags
  // like `--type feat --dry-run` straight into the ticket matcher.
  const typedQuery = positionalArgs(rest).join(" ");
  const lookup = await lookupTickets(ctx, signals, { explicitTicket, shouldSkipTicket, query: typedQuery });

  const discovery = discoverTicket({
    explicitTicket,
    shouldSkipTicket,
    branch: ctx.branch,
    query: typedQuery || lookup.query,
    commits: signals.commits,
    available: lookup.tickets,
    hasSearched: lookup.hasSearched,
    searchFailureReason: lookup.searchFailureReason,
    isProviderRanked: lookup.isProviderRanked,
  });
  const ticket = resolveTicketRef(discovery, ctx, {
    shouldSkipTicket,
    rejectedBranchTicket: lookup.rejectedBranchTicket,
  });

  for (const warning of lookup.warnings) out(globals, `! ${warning}`);

  if (explicitTicket && ticket && !lookup.isTicketVerified && !TICKET_ID_SHAPE.test(explicitTicket)) {
    out(globals, `warning: "${explicitTicket}" does not look like a ticket ID; continuing anyway`);
  }

  // Several tickets could match: ask before naming a branch after the wrong one.
  if (!ticket && !shouldSkipTicket && discovery.kind === "candidates") {
    const context: DecisionContext = {
      baseCommand: reinvocationPrefix(globals, "branch", rest),
      base,
      detected: diffSummaryLines(signals),
      crShort: git.crShort(),
    };
    const decision = decisionForDiscovery(discovery, context, { canCreateTicket: lookup.canCreateTicket });
    if (decision) {
      if (globals.isJson) outJson({ status: "ask", command: "branch", decision, warnings: lookup.warnings });
      else out(globals, renderDecision(decision));
      process.exitCode = EXIT_ASK;
      return;
    }
  }

  const plan = planBranch({
    ticket,
    shouldSkipTicket: shouldSkipTicket || !ticket,
    branches,
    currentBranch: ctx.branch,
    type,
    format: ctx.config.branch?.format,
    // Without a ticket the slug came out as literally `work/work`; the typed query
    // or the first commit subject describes the work instead.
    slugSource: ticket?.title ?? (typedQuery || signals.commits[0]),
  });

  // `--json` only picks the format; `--yes` is what authorizes creation.
  const shouldCreate = (plan.action === "create" || plan.action === "create-no-ticket")
    && !isDryRun && hasFlag(rest, "--yes", "-y");

  if (globals.isJson) {
    if (plan.action === "ask") process.exitCode = EXIT_ASK;
    if (!shouldCreate) {
      outJson({ status: "plan", command: "branch", ticket, plan, warnings: lookup.warnings });
      return;
    }
    sh(`git checkout -b ${shellQuote(plan.branch)}`, { cwd: ctx.cwd });
    outJson({ status: "created", command: "branch", ticket, plan, warnings: lookup.warnings });
    return;
  }

  if (plan.action === "reuse") {
    out(globals, `Reusing existing branch: ${plan.branch} (${plan.reason})`);
    return;
  }
  if (plan.action === "ask") {
    out(globals, [
      `Multiple branches exist for ${ticket?.id ?? "this work"}:`,
      "",
      ...plan.branches.map((b) => `- ${b.name}`),
      "",
      "Re-run with --ticket <ID> or checkout the right branch.",
    ].join("\n"));
    process.exitCode = EXIT_ASK;
    return;
  }
  out(globals, `${plan.action === "create-no-ticket" ? "Planned branch (no ticket)" : "Planned branch"}: ${plan.branch}`);
  if (isDryRun) return;
  if (!hasFlag(rest, "--yes", "-y")) {
    out(globals, "Re-run with --yes to create.");
    return;
  }
  sh(`git checkout -b ${shellQuote(plan.branch)}`, { cwd: ctx.cwd });
  out(globals, `Created branch ${plan.branch}`);
}
