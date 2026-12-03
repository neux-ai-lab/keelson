// `pr` / `mr` — resolve the ticket, then reuse or create the change request.
//
// When the ticket is ambiguous this command stops and returns a decision rather
// than guessing: the agent presents the options and re-invokes the chosen command.
import type { GlobalFlags } from "@/cli/args.ts";
import { flag, hasFlag } from "@/cli/args.ts";
import { loadCtx } from "@/cli/context.ts";
import { EXIT_ASK, EXIT_FAILED, EXIT_USAGE } from "@/cli/exit-codes.ts";
import { reinvocationPrefix } from "@/cli/invocation.ts";
import type { ComposedPR } from "@/cli/pr-compose.ts";
import { composePR, readPRTextFlags } from "@/cli/pr-compose.ts";
import { emitOutcome, makeOutcome } from "@/cli/pr-output.ts";
import { lookupTickets } from "@/cli/ticket-lookup.ts";
import { runTicketPhase } from "@/cli/ticket-phase.ts";
import { collectWorkSignals } from "@/cli/work-signals-git.ts";
import { SIBLINGS_RESOLVED_FLAG, planChangeRequest } from "@/core/workflow/change-requests.ts";
import type { DecisionContext } from "@/core/workflow/decisions.ts";
import { commandWithBase, renderDecision } from "@/core/workflow/decisions.ts";
import { linkStyleFor } from "@/core/workflow/ticket-links.ts";
import { quoteId } from "@/core/workflow/ticket-decisions.ts";
import { discoverTicket } from "@/core/workflow/tickets.ts";
import { diffSummaryLines } from "@/core/workflow/work-signals.ts";
import { gitProviderFor } from "@/git/providers.ts";

function usageConflict(opts: {
  explicitTicket?: string;
  shouldSkipTicket: boolean;
  shouldCreateTicket: boolean;
}): string | null {
  if (opts.explicitTicket && opts.shouldSkipTicket) return "--ticket and --no-ticket are mutually exclusive";
  if (opts.shouldCreateTicket && opts.shouldSkipTicket) return "--create-ticket and --no-ticket are mutually exclusive";
  if (opts.shouldCreateTicket && opts.explicitTicket) return "--create-ticket and --ticket are mutually exclusive";
  return null;
}

export async function cmdPR(globals: GlobalFlags, rest: string[], forceMR = false): Promise<void> {
  const ctx = loadCtx(globals);
  const host = ctx.git.name === "gitlab" || forceMR ? "gitlab" : "github";
  const git = gitProviderFor(host);
  const command = forceMR ? "mr" : "pr";
  const noun = git.crNoun();

  const explicitTicket = flag(rest, "--ticket");
  const shouldSkipTicket = hasFlag(rest, "--no-ticket");
  const shouldCreateTicket = hasFlag(rest, "--create-ticket");
  const isDryRun = hasFlag(rest, "--dry-run");
  const hasYes = hasFlag(rest, "--yes", "-y");
  const isDraft = hasFlag(rest, "--draft");

  const conflict = usageConflict({ explicitTicket, shouldSkipTicket, shouldCreateTicket });
  if (conflict) {
    emitOutcome(globals, makeOutcome({ command, status: "error", exitCode: EXIT_USAGE, warnings: [conflict] }), []);
    return;
  }

  let crs: Awaited<ReturnType<typeof git.listChangeRequests>> = [];
  try {
    crs = await git.listChangeRequests(ctx.cwd);
  } catch {
    crs = [];
  }

  const explicitBase = flag(rest, "--base");
  const defaultBase = explicitBase ?? ctx.config.repository?.defaultBase ?? "main";
  const signals = collectWorkSignals({ cwd: ctx.cwd, branch: ctx.branch, base: defaultBase });
  const lookup = await lookupTickets(ctx, signals, { explicitTicket, shouldSkipTicket });

  const discovery = discoverTicket({
    explicitTicket,
    shouldSkipTicket,
    branch: ctx.branch,
    query: lookup.query,
    commits: signals.commits,
    available: lookup.tickets,
    hasSearched: lookup.hasSearched,
    searchFailureReason: lookup.searchFailureReason,
    isProviderRanked: lookup.isProviderRanked,
  });

  const context: DecisionContext = {
    baseCommand: reinvocationPrefix(globals, command, rest),
    base: defaultBase,
    detected: diffSummaryLines(signals),
    crShort: git.crShort(),
  };

  const phase = await runTicketPhase({
    command, ctx, signals, discovery, lookup, context, noun,
    shouldSkipTicket, shouldCreateTicket, hasYes,
  });
  if (phase.status === "settled") {
    emitOutcome(globals, phase.outcome, phase.prose);
    return;
  }
  const { ticket, ticketSource, ticketCreated } = phase;

  // Set from inside `compose`; a ref so TypeScript does not narrow it to null.
  const composedRef: { current: ComposedPR | null } = { current: null };
  const plan = planChangeRequest({
    branch: ctx.branch,
    ticket,
    allCRs: crs,
    defaultBase,
    explicitBase,
    hasResolvedSiblings: hasFlag(rest, SIBLINGS_RESOLVED_FLAG),
    files: signals.files,
    commits: signals.commits,
    linkStyle: linkStyleFor({ provider: ctx.config.provider ?? "generic", host }),
    decisionContext: context,
    compose: ({ ticket: t, base: b, linkLine }) => {
      composedRef.current = composePR({
        cwd: ctx.cwd, config: ctx.config, branch: ctx.branch, ticket: t, linkLine, base: b,
        commits: signals.commits, files: signals.files, text: readPRTextFlags(rest),
      });
      return composedRef.current;
    },
  });

  const base = makeOutcome({
    command, status: "plan", ticket, ticketSource,
    isTicketVerified: lookup.isTicketVerified, plan, ticketCreated, warnings: lookup.warnings,
  });

  if (plan.action === "reuse") {
    emitOutcome(globals, { ...base, status: "reuse", changeRequest: plan.cr }, [
      `Existing ${noun} for ${ctx.branch}: ${plan.cr.id} — ${plan.cr.title} [${plan.cr.state}]`,
      "Reusing (no duplicate created).",
    ]);
    return;
  }
  if (plan.action === "ask") {
    emitOutcome(globals, { ...base, status: "ask", exitCode: EXIT_ASK, decision: plan.decision }, [
      renderDecision(plan.decision),
    ]);
    return;
  }

  // Text the agent passed (or a project template) can carry AI attribution or
  // break the title rules; nothing is created until it is fixed.
  const composed = composedRef.current;
  if (composed && !composed.lint.isValid) {
    emitOutcome(globals, { ...base, status: "error", exitCode: EXIT_USAGE, warnings: [...lookup.warnings, ...composed.lint.errors] }, [
      `${noun} text breaks the project conventions (template: ${composed.templateSource}); fix it and re-run.`,
    ]);
    return;
  }

  if (isDryRun || !hasYes) {
    emitOutcome(globals, base, [
      `Plan: create ${noun} ${ctx.branch} → ${plan.base}`,
      `Title: ${plan.title}`,
      "",
      plan.body.trimEnd(),
      "",
      isDryRun ? "Dry run — nothing created." : "Re-run with --yes to create.",
    ]);
    return;
  }

  // Planning without a branch is still useful; creating is not. Detached HEAD
  // reports "HEAD", and a CR from the base into itself is meaningless.
  if (!ctx.branch || ctx.branch === "HEAD" || ctx.branch === plan.base) {
    const reason = !ctx.branch || ctx.branch === "HEAD"
      ? "not on a branch (detached HEAD); check out a feature branch first"
      : `current branch ${ctx.branch} is the base branch; check out a feature branch first`;
    emitOutcome(globals, { ...base, status: "error", exitCode: EXIT_USAGE, warnings: [...lookup.warnings, reason] }, []);
    return;
  }

  try {
    const created = await git.createChangeRequest(ctx.cwd, {
      title: plan.title, body: plan.body, head: ctx.branch, base: plan.base, isDraft, ticketId: ticket?.id,
    });
    emitOutcome(globals, { ...base, status: "created", changeRequest: created }, [
      `Created ${noun} ${created.id}: ${created.title} (${ctx.branch} → ${plan.base})`,
    ]);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    // A ticket was created but the CR was not: name it so the retry reuses it
    // instead of orphaning it behind a second new ticket.
    const recovery = ticketCreated
      ? [
          `Ticket ${ticketCreated.id} was created. Retry with:`,
          `  ${commandWithBase({ ...context, base: plan.base }, `--ticket ${quoteId(ticketCreated.id)} --yes`)}`,
        ]
      : [];
    emitOutcome(
      globals,
      { ...base, status: "error", exitCode: EXIT_FAILED, warnings: [...lookup.warnings, `${noun} creation failed: ${reason}`] },
      recovery,
    );
  }
}
