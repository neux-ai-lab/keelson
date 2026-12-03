// Harness detection (§3): multi-signal scoring, confidence + evidence.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Detection } from "@/core/models.ts";

export interface HarnessSpec {
  id: string;
  displayName: string;
  signals: { path: string; weight: number; label: string }[];
  fileContentSignals?: { file: string; pattern: RegExp; weight: number; label: string }[];
}

export const HARNESS_SPECS: HarnessSpec[] = [
  {
    id: "codex", displayName: "Codex",
    signals: [
      { path: ".codex", weight: 0.55, label: ".codex/" },
      { path: "AGENTS.md", weight: 0.35, label: "AGENTS.md" },
      { path: ".agents/skills", weight: 0.2, label: ".agents/skills/" },
    ],
  },
  {
    id: "claude-code", displayName: "Claude Code",
    signals: [
      { path: ".claude", weight: 0.55, label: ".claude/" },
      { path: "CLAUDE.md", weight: 0.4, label: "CLAUDE.md" },
      { path: ".claude/skills", weight: 0.2, label: ".claude/skills/" },
    ],
  },
  {
    id: "opencode", displayName: "OpenCode",
    signals: [
      { path: ".opencode", weight: 0.5, label: ".opencode/" },
      { path: "opencode.json", weight: 0.45, label: "opencode.json" },
      { path: "opencode.jsonc", weight: 0.45, label: "opencode.jsonc" },
      { path: ".opencode/skills", weight: 0.2, label: ".opencode/skills/" },
    ],
  },
  {
    id: "cursor", displayName: "Cursor",
    signals: [
      { path: ".cursor", weight: 0.5, label: ".cursor/" },
      { path: ".cursor/rules", weight: 0.3, label: ".cursor/rules/" },
      { path: ".vscode/settings.json", weight: 0.15, label: "Cursor configuration (.vscode/settings.json)" },
    ],
    fileContentSignals: [
      { file: ".vscode/settings.json", pattern: /cursor/i, weight: 0.2, label: "Cursor configuration" },
    ],
  },
  {
    id: "gemini", displayName: "Gemini CLI",
    signals: [
      { path: ".gemini", weight: 0.55, label: ".gemini/" },
      { path: ".gemini/skills", weight: 0.2, label: ".gemini/skills/" },
      { path: "GEMINI.md", weight: 0.4, label: "GEMINI.md" },
    ],
  },
];

export function detectHarnesses(cwd: string): Detection[] {
  const out: Detection[] = [];
  for (const spec of HARNESS_SPECS) {
    let score = 0;
    const evidence: string[] = [];
    for (const s of spec.signals) {
      if (existsSync(join(cwd, s.path))) {
        score += s.weight;
        evidence.push(s.label);
      }
    }
    for (const f of spec.fileContentSignals ?? []) {
      const p = join(cwd, f.file);
      if (existsSync(p)) {
        try {
          const content = readFileSync(p, "utf8");
          if (f.pattern.test(content)) {
            score += f.weight;
            evidence.push(f.label);
          }
        } catch { /* ignore */ }
      }
    }
    // AGENTS.md is shared between codex/generic agents — small generic bump handled via codex spec only.
    if (score > 0) out.push({ kind: "harness", name: spec.id, confidence: Math.min(0.99, score), evidence });
  }
  return out.sort((a, b) => b.confidence - a.confidence);
}

export function primaryHarness(detections: Detection[]): Detection | null {
  return detections[0] ?? null;
}
