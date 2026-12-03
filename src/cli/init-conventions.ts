// What `init` sets up for commit and PR/MR conventions: an editable PR template
// and the commit-msg hook that enforces the commit rules.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { installCommitHook } from "@/cli/commit-hook.ts";
import { PROJECT_PR_TEMPLATE } from "@/cli/pr-compose.ts";
import { DEFAULT_PR_TEMPLATE } from "@/core/workflow/pr-template.ts";

export interface ConventionsSetup {
  /** Path written, or null when a template already existed (never overwritten). */
  prTemplate: string | null;
  /** Hook path, or a `!`-prefixed reason it was not installed. */
  commitHook: string;
}

export function setUpConventions(cwd: string, opts: { shouldInstallHook: boolean }): ConventionsSetup {
  const templatePath = join(cwd, PROJECT_PR_TEMPLATE);
  let prTemplate: string | null = null;
  if (!existsSync(templatePath)) {
    mkdirSync(dirname(templatePath), { recursive: true });
    writeFileSync(templatePath, DEFAULT_PR_TEMPLATE);
    prTemplate = PROJECT_PR_TEMPLATE;
  }
  if (!opts.shouldInstallHook) return { prTemplate, commitHook: "! skipped (--no-hook)" };
  try {
    const hook = installCommitHook(cwd, { isConfirmed: true, isForced: false });
    return { prTemplate, commitHook: hook.status === "conflict" ? `! ${hook.reason}` : hook.path };
  } catch {
    return { prTemplate, commitHook: "! not a git repository — run `keelson commit hook --yes` after git init" };
  }
}
