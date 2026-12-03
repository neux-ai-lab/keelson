// `commit` — compose, lint and create commits that follow the project conventions.
//
//   commit -m "<message>" [--yes]                 lint a message, then commit it
//   commit --summary "<text>" [--type t] [--scope s] [--yes]   compose one
//   commit lint (--file <path> | -m "<message>")  exit 1 when it breaks the rules
//   commit hook [--yes] [--force]                 install the commit-msg hook
import { readFileSync } from "node:fs";
import type { GlobalFlags } from "@/cli/args.ts";
import { flag, hasFlag, out, outJson } from "@/cli/args.ts";
import { installCommitHook } from "@/cli/commit-hook.ts";
import { configLayers, loadCtx } from "@/cli/context.ts";
import { resolveConfig } from "@/core/config/precedence.ts";
import { currentBranch, ticketIdFromBranch } from "@/core/discovery/git.ts";
import { EXIT_FAILED, EXIT_USAGE } from "@/cli/exit-codes.ts";
import { sh, shellQuote } from "@/core/shell.ts";
import { commitRules, composeCommitSubject, lintCommitMessage } from "@/core/workflow/commit-message.ts";
import { inferType, normalizeSummary } from "@/core/workflow/message-format.ts";

function report(globals: GlobalFlags, payload: Record<string, unknown>, prose: string[], exitCode = 0): void {
  if (exitCode !== 0) process.exitCode = exitCode;
  if (globals.isJson) outJson(payload);
  else out(globals, prose.join("\n"));
}

/**
 * Runs on every commit from the hook, so it reads only config and the branch name —
 * `loadCtx` also probes CLIs and MCP servers, which would make each commit slow.
 */
function cmdLint(globals: GlobalFlags, rest: string[]): void {
  const config = resolveConfig(configLayers(globals));
  const branch = currentBranch(globals.cwd);
  const file = flag(rest, "--file");
  const message = file ? readFileSync(file, "utf8") : (flag(rest, "-m", "--message") ?? "");
  const ticketId = branch ? (ticketIdFromBranch(branch) ?? undefined) : undefined;
  const lint = lintCommitMessage(message, config.commit, { ticketId });
  report(globals, { status: lint.isValid ? "valid" : "invalid", errors: lint.errors }, lint.isValid
    ? ["Commit message follows the conventions."]
    : ["Commit message rejected (keelson conventions):", ...lint.errors.map((e) => `- ${e}`)],
  lint.isValid ? 0 : EXIT_FAILED);
}

function cmdHook(globals: GlobalFlags, rest: string[]): void {
  const ctx = loadCtx(globals);
  const result = installCommitHook(ctx.cwd, { isConfirmed: hasFlag(rest, "--yes", "-y"), isForced: hasFlag(rest, "--force") });
  if (result.status === "conflict") {
    report(globals, result, [`! ${result.reason}`, `  ${result.path}`], EXIT_USAGE);
    return;
  }
  const prose = result.status === "plan"
    ? [`Plan: install the commit-msg hook at ${result.path}.`, "Re-run with --yes to install."]
    : [`commit-msg hook ${result.status}: ${result.path}`];
  report(globals, result, prose);
}

function composeMessage(rest: string[], ctx: ReturnType<typeof loadCtx>): string | null {
  const message = flag(rest, "-m", "--message");
  if (message) return message;
  const summary = flag(rest, "--summary");
  if (!summary) return null;
  const types = commitRules(ctx.config.commit).types;
  return composeCommitSubject({
    type: flag(rest, "--type") ?? inferType({ branch: ctx.branch, commits: [], types }),
    scope: flag(rest, "--scope"),
    ticket: ctx.branchTicket ?? undefined,
    summary: normalizeSummary(summary),
  }, ctx.config.commit);
}

export async function cmdCommit(globals: GlobalFlags, rest: string[]): Promise<void> {
  if (rest[0] === "lint") return cmdLint(globals, rest.slice(1));
  if (rest[0] === "hook") return cmdHook(globals, rest.slice(1));

  const ctx = loadCtx(globals);
  const message = composeMessage(rest, ctx);
  if (!message) {
    report(globals, { status: "error", errors: ["pass -m \"<message>\" or --summary \"<text>\""] }, [
      'Usage: keelson commit -m "feat(AUTH-1): add login" [--yes]',
      '   or: keelson commit --summary "add login" [--type feat] [--scope api] [--yes]',
    ], EXIT_USAGE);
    return;
  }
  const lint = lintCommitMessage(message, ctx.config.commit, { ticketId: ctx.branchTicket ?? undefined });
  if (!lint.isValid) {
    report(globals, { status: "error", message, errors: lint.errors }, [
      `Rejected: "${message.split("\n")[0]}"`, ...lint.errors.map((e) => `- ${e}`),
    ], EXIT_USAGE);
    return;
  }
  if (!hasFlag(rest, "--yes", "-y")) {
    report(globals, { status: "plan", message }, [`Plan: commit "${message}"`, "Re-run with --yes to commit the staged changes."]);
    return;
  }
  try {
    sh("git diff --cached --quiet", { cwd: ctx.cwd });
    report(globals, { status: "error", message, errors: ["nothing is staged"] }, ["Nothing is staged — run git add first."], EXIT_USAGE);
    return;
  } catch {
    // Non-zero exit: there are staged changes, which is what we want.
  }
  // The commit-msg hook runs without our flags; hand it the same `--config` overrides
  // so it enforces what this command just checked, not a stricter subset.
  if (globals.configSets.length > 0) process.env["KEELSON_CONFIG"] = globals.configSets.join("\n");
  try {
    sh(`git commit --cleanup=strip -m ${shellQuote(message)}`, { cwd: ctx.cwd, shouldSilenceStderr: true });
    const sha = sh("git rev-parse --short HEAD", { cwd: ctx.cwd }).trim();
    report(globals, { status: "created", message, sha }, [`Committed ${sha}: ${message}`]);
  } catch (error) {
    const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
    report(globals, { status: "error", message, errors: [reason] }, [`Commit failed: ${reason}`], EXIT_FAILED);
  }
}
