// User-level ("global") skill install: one install makes Keelson available to the
// agent in every repository, not only the ones that ran `keelson init`.
//
// Verified locations (official docs, 2026):
// - Claude Code reads personal skills from ~/.claude/skills/<name>/SKILL.md.
// - Codex, OpenCode and Gemini CLI all read ~/.agents/skills/<name>/SKILL.md.
// Cursor has no file-based global rules location, so it stays per-repo (`init`).
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { skillBody } from "@/integrations/skill-body.ts";

export interface UserTarget {
  /** Agents that load skills from this location. */
  agents: string;
  /** Path relative to the home directory. */
  rel: string;
}

export const USER_TARGETS: UserTarget[] = [
  { agents: "Claude Code", rel: ".claude/skills/keelson/SKILL.md" },
  { agents: "Codex, OpenCode, Gemini CLI", rel: ".agents/skills/keelson/SKILL.md" },
];

export interface UserTargetStatus extends UserTarget {
  path: string;
  /** `~/…` form for display. */
  display: string;
  isInstalled: boolean;
  /** Installed, but from an older Keelson: re-run install to refresh it. */
  isOutdated: boolean;
}

export function userInstallStatus(home = homedir()): UserTargetStatus[] {
  return USER_TARGETS.map((target) => {
    const path = join(home, target.rel);
    const isInstalled = existsSync(path);
    const isOutdated = isInstalled && readFileSync(path, "utf8") !== skillBody(target.agents);
    return { ...target, path, display: `~/${target.rel}`, isInstalled, isOutdated };
  });
}

export function installUserSkills(home = homedir()): UserTargetStatus[] {
  for (const target of USER_TARGETS) {
    const path = join(home, target.rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, skillBody(target.agents));
  }
  return userInstallStatus(home);
}

/** Removes only Keelson's own skill folders; nothing else under ~/.claude or ~/.agents. */
export function uninstallUserSkills(home = homedir()): string[] {
  const removed: string[] = [];
  for (const target of USER_TARGETS) {
    const dir = dirname(join(home, target.rel));
    if (!existsSync(dir)) continue;
    rmSync(dir, { recursive: true, force: true });
    removed.push(`~/${dirname(target.rel)}`);
  }
  return removed;
}
