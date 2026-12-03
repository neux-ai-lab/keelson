// `ticket find` / `ticket create` — discovery without duplicates (§13, §32-34).
import type { GlobalFlags } from "@/cli/args.ts";
import { flag, hasFlag, out, outJson } from "@/cli/args.ts";
import { loadCtx } from "@/cli/context.ts";
import { EXIT_ASK, EXIT_FAILED, EXIT_USAGE } from "@/cli/exit-codes.ts";
import { positionalArgs, reinvocationPrefix } from "@/cli/invocation.ts";
import { lookupTickets } from "@/cli/ticket-lookup.ts";
import { collectWorkSignals } from "@/cli/work-signals-git.ts";
import type { DecisionContext } from "@/core/workflow/decisions.ts";
import { renderDecision } from "@/core/workflow/decisions.ts";
import { decisionForDiscovery } from "@/core/workflow/ticket-decisions.ts";
import { discoverTicket } from "@/core/workflow/tickets.ts";
import { diffSummaryLines } from "@/core/workflow/work-signals.ts";
import { getTicketProvider } from "@/providers/types.ts";

export async function cmdTicket(globals: GlobalFlags, rest: string[]): Promise<void> {
  const ctx = loadCtx(globals);
  const sub = rest[0] ?? "";

  if (sub === "create") return createTicket(globals, rest, ctx);
  return findTicket(globals, rest, ctx, sub);
}

async function findTicket(
  globals: GlobalFlags,
  rest: string[],
  ctx: Awaited<ReturnType<typeof loadCtx>>,
  sub: string,
): Promise<void> {
  const base = ctx.config.repository?.defaultBase ?? "main";
  const signals = collectWorkSignals({ cwd: ctx.cwd, branch: ctx.branch, base });
  // `ticket find x y` and `ticket x y` both treat the trailing words as the query.
  const typed = flag(rest, "--query", "-q") ?? positionalArgs(rest).slice(sub === "find" ? 1 : 0).join(" ");
  const lookup = await lookupTickets(ctx, signals, { query: typed });
  const query = typed || lookup.query;

  const discovery = discoverTicket({
    query,
    branch: ctx.branch,
    commits: signals.commits,
    available: lookup.tickets,
    hasSearched: lookup.hasSearched,
    searchFailureReason: lookup.searchFailureReason,
    isProviderRanked: lookup.isProviderRanked,
  });

  const context: DecisionContext = {
    baseCommand: reinvocationPrefix(globals, "pr", []),
    base,
    detected: diffSummaryLines(signals),
    crShort: "PR",
  };
  const decision = decisionForDiscovery(discovery, context, { canCreateTicket: lookup.canCreateTicket });

  if (globals.isJson) {
    outJson({
      status: decision ? "ask" : "plan",
      command: "ticket",
      query,
      result: discovery,
      decision,
      warnings: lookup.warnings,
    });
    if (decision) process.exitCode = EXIT_ASK;
    return;
  }

  for (const warning of lookup.warnings) out(globals, `! ${warning}`);
  if (discovery.kind === "matched" || discovery.kind === "explicit") {
    out(globals, `${discovery.ticket.id} — ${discovery.ticket.title}`);
    return;
  }
  if (discovery.kind === "no-ticket") {
    out(globals, "no-ticket mode");
    return;
  }
  if (decision) {
    out(globals, renderDecision(decision));
    process.exitCode = EXIT_ASK;
  }
}

async function createTicket(
  globals: GlobalFlags,
  rest: string[],
  ctx: Awaited<ReturnType<typeof loadCtx>>,
): Promise<void> {
  const title = flag(rest, "--title") ?? positionalArgs(rest).slice(1).join(" ");
  const body = flag(rest, "--body") ?? "";
  if (!title) {
    out(globals, 'Usage: keelson ticket create --title "..." [--body "..."]');
    process.exitCode = EXIT_USAGE;
    return;
  }

  // `--json` is a format, never an authorization: only `--yes` creates.
  if (!hasFlag(rest, "--yes", "-y")) {
    const plan = { status: "plan", command: "ticket create", draft: { title, body } };
    if (globals.isJson) outJson(plan);
    else out(globals, `Plan: create ticket "${title}" on ${ctx.config.provider} via ${ctx.selectedTransport}\nRe-run with --yes to create.`);
    return;
  }

  const provider = getTicketProvider(ctx.config.provider ?? "generic", ctx.selectedTransport);
  if (!provider) {
    out(globals, `No ticket provider available for "${ctx.config.provider ?? "generic"}"`);
    process.exitCode = EXIT_USAGE;
    return;
  }
  if (!provider.capabilities().canCreateTicket) {
    out(globals, `Provider "${ctx.config.provider}" cannot create tickets over "${ctx.selectedTransport}"`);
    process.exitCode = EXIT_USAGE;
    return;
  }

  try {
    const ticket = await provider.create({ title, body });
    if (globals.isJson) outJson({ status: "created", command: "ticket create", ticket });
    else out(globals, `Created ${ticket.id} — ${ticket.title}`);
  } catch (error) {
    out(globals, `create failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = EXIT_FAILED;
  }
}
