// Harness integration generators (§4). Thin: point at the universal core, never duplicate workflow.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cursorBody, skillBody } from "@/integrations/skill-body.ts";

export interface IntegrationTarget {
  id: string;
  displayName: string;
  paths: string[]; // relative to repo root
}

export const INTEGRATION_TARGETS: IntegrationTarget[] = [
  // Codex loads repo skills from `.agents/skills` (cwd up to the repo root), not `.codex/skills`.
  { id: "codex", displayName: "Codex", paths: [".agents/skills/keelson/SKILL.md"] },
  { id: "claude-code", displayName: "Claude Code", paths: [".claude/skills/keelson/SKILL.md"] },
  { id: "opencode", displayName: "OpenCode", paths: [".opencode/skills/keelson/SKILL.md"] },
  { id: "cursor", displayName: "Cursor", paths: [".cursor/rules/keelson.mdc"] },
  { id: "gemini", displayName: "Gemini CLI", paths: [".gemini/skills/keelson/SKILL.md"] },
  { id: "generic", displayName: "Generic", paths: ["KEELSON.md"] },
];

export function generateIntegrations(cwd: string, harnessIds: string[]): string[] {
  const created: string[] = [];
  for (const id of harnessIds) {
    const target = INTEGRATION_TARGETS.find((t) => t.id === id);
    if (!target) continue;
    for (const rel of target.paths) {
      const full = join(cwd, rel);
      const body = id === "cursor" ? cursorBody() : skillBody(target.displayName);
      mkdirSync(join(full, ".."), { recursive: true });
      writeFileSync(full, body);
      created.push(rel);
    }
  }
  return created;
}

export function integrationStatus(cwd: string): { harness: string; isInstalled: boolean; paths: string[] }[] {
  return INTEGRATION_TARGETS.filter((t) => t.id !== "generic").map((t) => ({
    harness: t.id,
    paths: t.paths,
    isInstalled: t.paths.some((p) => existsSync(join(cwd, p))),
  }));
}
