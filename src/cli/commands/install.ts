// `install` / `uninstall` — put the Keelson skill where each agent loads user-level
// skills, so it is available in every repo. `init` stays the per-repo step (config,
// PR template, hook) and the skill tells the agent to run it when a repo has none.
import { execSync } from "node:child_process";
import type { GlobalFlags } from "@/cli/args.ts";
import { hasFlag, out, outJson } from "@/cli/args.ts";
import { installUserSkills, uninstallUserSkills, userInstallStatus } from "@/integrations/user-install.ts";

function isOnPath(): boolean {
  try {
    execSync("command -v keelson", { stdio: "ignore", shell: "/bin/sh" });
    return true;
  } catch {
    return false;
  }
}

function planMark(target: { isInstalled: boolean; isOutdated: boolean }): string {
  if (!target.isInstalled) return "+ add";
  return target.isOutdated ? "↻ update" : "= keep";
}

const PATH_WARNING = "`keelson` is not on your PATH — agents call it by name. Add its folder to PATH.";

export function cmdInstall(globals: GlobalFlags, rest: string[]): void {
  const isOnPathNow = isOnPath();
  if (!hasFlag(rest, "--yes", "-y")) {
    const status = userInstallStatus();
    if (globals.isJson) { outJson({ status: "plan", targets: status, isOnPath: isOnPathNow }); return; }
    out(globals, [
      "Plan: install the Keelson skill for every repo:",
      ...status.map((t) => `  ${planMark(t)}  ${t.display}  (${t.agents})`),
      "Cursor has no global rules location: run `keelson init` in each repo for Cursor.",
      ...(isOnPathNow ? [] : [`! ${PATH_WARNING}`]),
      "Re-run with --yes to install.",
    ].join("\n"));
    return;
  }
  const status = installUserSkills();
  if (globals.isJson) { outJson({ status: "installed", targets: status, isOnPath: isOnPathNow }); return; }
  out(globals, [
    "Installed the Keelson skill:",
    ...status.map((t) => `  ✓ ${t.display}  (${t.agents})`),
    "",
    "Your agents now know Keelson in every repo. In a repo without .keelson/config.json",
    "they run `keelson init --yes --no-skills` the first time they need it.",
    ...(isOnPathNow ? [] : ["", `! ${PATH_WARNING}`]),
  ].join("\n"));
}

export function cmdUninstall(globals: GlobalFlags): void {
  const removed = uninstallUserSkills();
  if (globals.isJson) { outJson({ status: "uninstalled", removed }); return; }
  out(globals, removed.length > 0
    ? ["Removed:", ...removed.map((r) => `  - ${r}`)].join("\n")
    : "Nothing to remove: no user-level Keelson skill was installed.");
}
