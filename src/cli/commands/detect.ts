import type { GlobalFlags } from "@/cli/args.ts";
import { out, outJson } from "@/cli/args.ts";
import { loadCtx } from "@/cli/context.ts";
import { gitProviderFor } from "@/git/providers.ts";
import { buildStack, stackForBranch } from "@/core/graph/stacks.ts";

export async function cmdDetect(globals: GlobalFlags): Promise<void> {
  const ctx = loadCtx(globals);
  const git = gitProviderFor(ctx.git.name);
  let crs: Awaited<ReturnType<typeof git.listChangeRequests>> = [];
  try { crs = await git.listChangeRequests(ctx.cwd); } catch { crs = []; }
  const inStack = stackForBranch(crs, ctx.branch, ctx.branchTicket ?? undefined);
  const stack = inStack.length > 0
    ? buildStack({ id: ctx.branchTicket ?? ctx.branch ?? "stack", ticketId: ctx.branchTicket ?? undefined, crs: inStack, base: ctx.config.repository?.defaultBase ?? "main" })
    : null;
  const currentCR = crs.find((c) => c.head === ctx.branch) ?? null;

  if (globals.isJson) {
    outJson({
      harness: ctx.harnesses[0]?.name ?? "generic",
      harnesses: ctx.harnesses,
      ticketProvider: ctx.config.provider,
      transport: ctx.selectedTransport,
      git: ctx.git.name,
      branch: ctx.branch,
      ticket: ctx.branchTicket,
      pr: currentCR?.id ?? null,
      changeRequest: currentCR,
      stack,
      model: ctx.model,
    });
    return;
  }
  const L = [
    `Harness:\n${ctx.harnesses[0]?.name ?? "generic"}`,
    ``,
    `Ticket:\n${ctx.config.provider}`,
    ``,
    `Transport:\n${ctx.selectedTransport}`,
    ``,
    `Git:\n${ctx.git.name}`,
    ``,
    `Current branch:\n${ctx.branch || "(none)"}`,
    ``,
    `Current ticket:\n${ctx.branchTicket ?? "(none)"}`,
    ``,
    `Current ${git.crShort()}:\n${currentCR?.id ?? "(none)"}`,
    ``,
    `Stack:\n${stack ? stack.id : "(none)"}`,
    ``,
    `Model:\n${ctx.model.requested} → ${ctx.model.resolved}`,
  ];
  out(globals, L.join("\n") + "\n");
}
