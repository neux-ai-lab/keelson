import type { GlobalFlags } from "@/cli/args.ts";
import { flag, hasFlag, out, outJson } from "@/cli/args.ts";
import { loadCtx } from "@/cli/context.ts";
import { gitProviderFor } from "@/git/providers.ts";
import { shellQuote } from "@/core/shell.ts";
import { buildStack, stackCandidates, stackForBranch, withLocalBranches } from "@/core/graph/stacks.ts";
import { branchWork, createStackBranches, localStackBranches } from "@/cli/stack-local.ts";
import { composePR } from "@/cli/pr-compose.ts";
import { inferSummary } from "@/core/workflow/message-format.ts";
import { renderStack } from "@/core/graph/render.ts";
import { linkStyleFor, ticketLinkLine } from "@/core/workflow/ticket-links.ts";

import { planStackPush, planStackUpdate, stackNext, stackPrev, formatNext, formatPrev } from "@/core/workflow/stacks.ts";
import { mapNaturalLanguage } from "@/core/workflow/nl.ts";

const STACK_SUBCOMMANDS = ["status", "create", "push", "update", "sync", "rebase", "next", "previous"];

export async function cmdStack(globals: GlobalFlags, rest: string[]): Promise<void> {
  // NL passthrough: `keelson stack "show my PR stack"` etc.
  const requestedSub = rest[0];
  if (requestedSub !== undefined && !STACK_SUBCOMMANDS.includes(requestedSub)) {
    const mapped = mapNaturalLanguage(rest.join(" "));
    if (mapped) {
      out(globals, `Interpreted as: keelson ${mapped}`);
      rest = mapped.split(" ").slice(1);
    }
  }
  const sub = rest[0] ?? "status";
  const ctx = loadCtx(globals);
  const git = gitProviderFor(ctx.git.name);
  let crs: Awaited<ReturnType<typeof git.listChangeRequests>> = [];
  // Merged CRs are included so `update`/`sync`/`rebase` can see a merged parent.
  try { crs = stackCandidates(await git.listChangeRequests(ctx.cwd, { isIncludingMerged: true })); } catch { crs = []; }
  const inStack = stackForBranch(crs, ctx.branch, ctx.branchTicket ?? undefined);
  const stack = buildStack({
    id: ctx.branchTicket ?? ctx.branch ?? "stack",
    ticketId: ctx.branchTicket ?? undefined,
    crs: inStack,
    base: ctx.config.repository?.defaultBase ?? "main",
  });
  const currentCR = crs.find((c) => c.head === ctx.branch) ?? null;

  switch (sub) {
    case "status": {
      if (globals.isJson) { outJson({ stack, crs: inStack, currentCR: currentCR?.id ?? null }); return; }
      if (inStack.length === 0) {
        out(globals, `No stack found for branch ${ctx.branch || "(none)"}.`);
        return;
      }
      out(globals, renderStack({ stack, currentBranch: ctx.branch, currentCR: currentCR?.id, host: ctx.git.name }));
      return;
    }
    case "create": {
      const shouldAddCurrent = hasFlag(rest, "--add-current");
      const ticketId = flag(rest, "--ticket") ?? ctx.branchTicket ?? undefined;
      const base = flag(rest, "--base") ?? ctx.config.repository?.defaultBase ?? "main";
      const names: string[] = (flag(rest, "--units") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      const isConfirmed = hasFlag(rest, "--yes", "-y");
      const hasStack = inStack.length > 0 && !shouldAddCurrent;
      const units = names.map((name, i) => ({ branch: name, parent: names[i - 1] ?? base }));
      if (globals.isJson && !isConfirmed) { outJson({ plan: "create", ticketId, base, shouldAddCurrent, units, hasStack }); return; }
      if (hasStack) {
        out(globals, `A stack already exists for ${stack.id} (${inStack.length} items). Use --add-current to append, or inspect with: keelson stack status`);
        return;
      }
      if (!globals.isJson) {
        out(globals, [
          `Stack create plan (ticket: ${ticketId ?? "(none — use --ticket)"}):`,
          "",
          base,
          ...units.map((u, i) => ` ↓\n${u.branch}  (order ${i + 1}, base: ${u.parent})`),
          units.length === 0 ? " ↓\n<name your branches with --units base,api,ui>" : "",
          "",
          "Each branch is created from its parent. Commit on each one, then run",
          "`keelson stack push --yes` to push them and open the PRs/MRs in order.",
          isConfirmed ? "" : "Re-run with --yes to create the branches.",
        ].join("\n"));
      }
      if (!isConfirmed || units.length === 0) return;
      const results = createStackBranches(ctx.cwd, units);
      if (globals.isJson) { outJson({ status: "created", units: results }); return; }
      for (const r of results) out(globals, r.error ? `! ${r.branch}: ${r.error}` : `Created branch ${r.branch} from ${r.parent}`);
      return;
    }
    case "push": {
      let local: string[] = [];
      try { local = (await git.listBranches(ctx.cwd)).map((b) => b.name); } catch { local = []; }
      // New stacked branches have no PR yet, so the remote graph cannot see them.
      const locals = localStackBranches({ cwd: ctx.cwd, stack, localBranches: local, allCRs: crs, currentBranch: ctx.branch });
      const plan = planStackPush(withLocalBranches(stack, locals), local, crs);
      if (globals.isJson) { outJson(plan); return; }
      out(globals, [
        "Stack push plan (dependency order):",
        ...plan.orderedBranches.map((b, i) => `${i + 1}. push ${b}`),
        ...plan.toCreate.map((c) => `+ create ${git.crShort()} ${c.head} → ${c.base}`),
        ...plan.skipped.map((s) => `= skip ${s} (already has ${git.crShort()})`),
        "",
        "Re-run with --yes to push + create missing PRs/MRs (no duplicates).",
      ].join("\n"));
      if (!hasFlag(rest, "--yes", "-y")) return;
      const { execSync } = await import("node:child_process");
      for (const b of plan.orderedBranches) {
        try { execSync(`git push -u origin ${shellQuote(b)}`, { cwd: ctx.cwd, stdio: "inherit", timeout: 60000 }); }
        catch { out(globals, `push failed for ${b} (continuing)`); }
      }
      // Providers send the body verbatim, so the stack items must carry their own link.
      const linkStyle = linkStyleFor({ provider: ctx.config.provider ?? "generic", host: ctx.git.name });
      const stackTicket = stack.ticketId
        ? { id: stack.ticketId, title: stack.ticketTitle ?? stack.ticketId, provider: ctx.config.provider ?? "generic" }
        : null;
      const linkLine = ticketLinkLine(stackTicket, linkStyle);
      for (const c of plan.toCreate) {
        // Each item is described by its own commits, not the stack's ticket title —
        // otherwise every PR in the stack would get the same title.
        const work = branchWork(ctx.cwd, c.base, c.head);
        const { title, body, lint } = composePR({
          cwd: ctx.cwd, config: ctx.config, branch: c.head, ticket: stackTicket, linkLine, base: c.base,
          ...work, text: { summary: inferSummary({ ticket: null, ...work }) },
        });
        if (!lint.isValid) { out(globals, `skip ${c.head}: ${lint.errors.join("; ")}`); continue; }
        try {
          const created = await git.createChangeRequest(ctx.cwd, { title, body, head: c.head, base: c.base, ticketId: stack.ticketId });
          out(globals, `Created ${created.id} ${c.head} → ${c.base}`);
        } catch (e) { out(globals, `create failed for ${c.head}: ${(e as Error).message}`); }
      }
      return;
    }
    case "update":
    case "sync":
    case "rebase": {
      const { transitions, text } = planStackUpdate(stack);
      if (globals.isJson) { outJson({ transitions }); return; }
      out(globals, text);
      if (transitions.length === 0) return;
      if (sub === "rebase" && !hasFlag(rest, "--yes", "-y")) {
        out(globals, "Rebase is destructive: re-run with --yes after reviewing the plan.");
        return;
      }
      if (!hasFlag(rest, "--yes", "-y")) {
        out(globals, "No changes applied. Re-run with --yes to apply base retargets.");
        return;
      }
      for (const t of transitions) {
        try {
          await git.updateChangeRequest(ctx.cwd, t.changeRequest, { base: t.to });
          out(globals, `Retargeted ${t.changeRequest}: ${t.from} → ${t.to}`);
        } catch (e) { out(globals, `retarget failed for ${t.changeRequest}: ${(e as Error).message}`); }
      }
      return;
    }
    case "next": {
      if (!currentCR) { out(globals, "No current PR in stack for this branch."); return; }
      const r = stackNext(stack, currentCR.id, inStack);
      if (globals.isJson) { outJson(r); return; }
      out(globals, formatNext(r));
      return;
    }
    case "previous": {
      if (!currentCR) { out(globals, "No current PR in stack for this branch."); return; }
      const r = stackPrev(stack, currentCR.id, inStack);
      if (globals.isJson) { outJson(r); return; }
      out(globals, formatPrev(r));
      return;
    }
    default: {
      out(globals, `Unknown stack subcommand: ${sub}`);
      process.exitCode = 2;
    }
  }
}
