import { sh } from "@/core/shell.ts";
import type { GlobalFlags } from "@/cli/args.ts";
import { out, outJson } from "@/cli/args.ts";
import { loadCtx } from "@/cli/context.ts";
import { gitProviderFor } from "@/git/providers.ts";
import { buildStack, stackForBranch } from "@/core/graph/stacks.ts";

function gitStatus(cwd: string): string {
  try { return sh("git status --short", { cwd, shouldSilenceStderr: true, timeoutMs: 5000 }); }
  catch { return ""; }
}

export async function cmdStatus(globals: GlobalFlags): Promise<void> {
  const ctx = loadCtx(globals);
  const git = gitProviderFor(ctx.git.name);
  let crs: Awaited<ReturnType<typeof git.listChangeRequests>> = [];
  try { crs = await git.listChangeRequests(ctx.cwd); } catch { crs = []; }
  const currentCR = crs.find((c) => c.head === ctx.branch) ?? null;
  const inStack = stackForBranch(crs, ctx.branch, ctx.branchTicket ?? undefined);
  const status = gitStatus(ctx.cwd);
  if (globals.isJson) {
    outJson({
      branch: ctx.branch, ticket: ctx.branchTicket, pr: currentCR?.id ?? null,
      stackSize: inStack.length, dirty: status.length > 0, status,
      provider: ctx.config.provider, transport: ctx.selectedTransport, host: ctx.git.name, model: ctx.model,
    });
    return;
  }
  out(globals, [
    `Branch: ${ctx.branch || "(none)"}`,
    `Ticket: ${ctx.branchTicket ?? "(none)"}`,
    `${git.crShort()}: ${currentCR ? `${currentCR.id} ${currentCR.title} [${currentCR.state}]` : "(none)"}`,
    `Stack: ${inStack.length > 0 ? `${inStack.length} item(s)` : "(none)"}`,
    `Worktree: ${status ? "dirty" : "clean"}`,
    status ? `\n${status}` : "",
    ``,
    `Provider: ${ctx.config.provider} · Transport: ${ctx.selectedTransport} · Host: ${ctx.git.name} · Model: ${ctx.model.requested} → ${ctx.model.resolved}`,
  ].join("\n"));
  void buildStack;
}
