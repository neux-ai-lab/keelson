// Config declared in the files a team writes for its agents. They outrank
// `.keelson/config.json`: AGENTS.md, CLAUDE.md, skills and commands are where
// the team states how it works, and the config file only fills in what they leave out.
//
// Prose cannot be parsed reliably, so a file opts in with a fenced block:
//
//   ```keelson
//   { "commit": { "allowBody": true } }
//   ```
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { ConfigLayer } from "@/core/config/precedence.ts";
import { mergeLayer } from "@/core/config/precedence.ts";
import { configLayerSchema } from "@/core/config/schema.ts";

/** Tiers in increasing priority; within a tier, files apply in path order. */
const TIERS: { name: string; files: string[]; dirs: { root: string; match: RegExp }[] }[] = [
  {
    name: "project instructions",
    files: ["AGENTS.md", "GEMINI.md", ".github/copilot-instructions.md", "CLAUDE.md", ".claude/CLAUDE.md", "CLAUDE.local.md"],
    dirs: [{ root: ".cursor/rules", match: /\.mdc?$/ }],
  },
  {
    name: "skills",
    files: [],
    dirs: [".claude/skills", ".codex/skills", ".opencode/skills", ".gemini/skills", ".agents/skills"]
      .map((root) => ({ root, match: /(^|\/)SKILL\.md$/ })),
  },
  {
    name: "commands",
    files: [],
    dirs: [".claude/commands", ".codex/prompts", ".opencode/command", ".opencode/commands"]
      .map((root) => ({ root, match: /\.md$/ })),
  },
];

/** keelson's own generated integrations restate defaults; they never configure. */
const OWN_FILES = /(^|\/)(keelson\/SKILL\.md|keelson\.mdc|KEELSON\.md)$/;
const BLOCK = /^```keelson[^\n]*\n([\s\S]*?)^```/gm;
const MAX_DEPTH = 4;

function walk(dir: string, depth = 0): string[] {
  if (depth > MAX_DEPTH || !existsSync(dir)) return [];
  const found: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    const stat = statSync(path, { throwIfNoEntry: false });
    if (stat?.isDirectory()) found.push(...walk(path, depth + 1));
    else if (stat?.isFile()) found.push(path);
  }
  return found;
}

export interface InstructionScan {
  layer: ConfigLayer;
  /** Files that contributed a block, lowest priority first (repo-relative). */
  sources: string[];
  /** Leaf key (`commit.allowBody`) → the file whose block set it last (the one that wins). */
  keySources: Record<string, string>;
  warnings: string[];
}

/** `{ commit: { allowBody: true } }` → ["commit.allowBody"]. Arrays are leaves. */
export function leafKeys(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return prefix ? [prefix] : [];
  return Object.entries(value).flatMap(([key, child]) => leafKeys(child, prefix ? `${prefix}.${key}` : key));
}

function parseBlocks(text: string, source: string, scan: InstructionScan): void {
  for (const match of text.matchAll(BLOCK)) {
    let raw: unknown;
    try {
      raw = JSON.parse(match[1] ?? "");
    } catch (error) {
      scan.warnings.push(`${source}: keelson block is not valid JSON (${(error as Error).message})`);
      continue;
    }
    const result = configLayerSchema.safeParse(raw);
    if (!result.success) {
      const issues = result.error.issues.map((i) => `${i.path.join(".") || "(root)"} ${i.message}`);
      scan.warnings.push(`${source}: keelson block ignored — ${issues.join("; ")}`);
      continue;
    }
    scan.layer = mergeLayer(scan.layer, result.data);
    for (const key of leafKeys(result.data)) scan.keySources[key] = source;
    if (!scan.sources.includes(source)) scan.sources.push(source);
  }
}

export function loadInstructionConfig(cwd: string): InstructionScan {
  const scan: InstructionScan = { layer: {}, sources: [], keySources: {}, warnings: [] };
  for (const tier of TIERS) {
    const paths = [
      ...tier.files.map((f) => join(cwd, f)).filter((p) => existsSync(p)),
      ...tier.dirs.flatMap(({ root, match }) => walk(join(cwd, root)).filter((p) => match.test(p))),
    ];
    for (const path of paths) {
      const source = relative(cwd, path);
      if (OWN_FILES.test(source)) continue;
      const text = readFileSync(path, "utf8");
      if (text.includes("```keelson")) parseBlocks(text, source, scan);
    }
  }
  return scan;
}
