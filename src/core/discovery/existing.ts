// Probing for MCPs/CLIs that ALREADY exist (§5, §6).
// MCPs: scan harness MCP config files (repo + home) for known servers, plus MCP_SERVERS env.
// CLIs: check PATH binaries per provider and capture versions as evidence.

import { existsSync, readFileSync, statSync, accessSync, constants, openSync, readSync, closeSync } from "node:fs";
import { homedir } from "node:os";
import { join, delimiter } from "node:path";
import { sh, shellQuote } from "@/core/shell.ts";
import type { CustomProviderDef } from "@/core/config/schema.ts";

/** Provider → CLI binaries that can serve it (in preference order). Jira uses `acli`. */
export const CLI_CANDIDATES: Record<string, string[]> = {
  linear: ["linear"],
  jira: ["jira", "acli"],
  "github-issues": ["gh"],
  generic: ["gh", "glab"],
};

/** Candidates merged with user-defined custom providers. */
export function cliCandidates(provider: string, custom?: Record<string, CustomProviderDef>): string[] {
  const base = CLI_CANDIDATES[provider] ?? [];
  const extra = custom?.[provider]?.cli ?? [];
  return [...new Set([...extra, ...base])];
}

/** Git host → CLI binaries. */
export const GIT_CLI: Record<string, string[]> = {
  github: ["gh"],
  gitlab: ["glab"],
  generic: ["gh", "glab"],
};

/** MCP server keyword → normalized provider key. */
const MCP_PROVIDER_KEYWORDS: [string, RegExp][] = [
  ["linear", /linear/i],
  ["jira", /jira|atlassian/i],
  ["github-issues", /github/i],
  ["gitlab", /gitlab/i],
];

/** Repo-level MCP config files (harness-native). */
const MCP_CONFIG_FILES = [
  ".mcp.json", // Claude Code
  ".cursor/mcp.json", // Cursor
  "opencode.json", // OpenCode (mcp key)
  "opencode.jsonc",
  ".codex/config.toml", // Codex (mcp_servers)
  ".gemini/settings.json", // Gemini CLI (mcpServers)
];

/** Home-level MCP configs worth scanning (small, known files only). */
const HOME_MCP_FILES = [
  ".codex/config.toml",
  ".cursor/mcp.json",
];

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function readCapped(path: string, max = 200_000): string {
  try {
    if (!existsSync(path)) return "";
    if (statSync(path).size <= max) return readFileSync(path, "utf8");
    // Read only the first `max` bytes: the cap exists so a huge file is never loaded.
    const fd = openSync(path, "r"), buf = Buffer.alloc(max);
    try { return buf.subarray(0, readSync(fd, buf, 0, max, 0)).toString("utf8"); } finally { closeSync(fd); }
  } catch {
    return "";
  }
}

/**
 * Home directory used for global MCP config probing. `KEELSON_HOME` overrides
 * it so a run is reproducible: without this, a developer's own `~/.codex/config.toml`
 * can change which transport gets selected.
 */
export function effectiveHome(): string {
  return process.env["KEELSON_HOME"] ?? homedir();
}

export function probeMcpConfigs(
  cwd: string,
  home: string = effectiveHome(),
  env: NodeJS.ProcessEnv = process.env,
  custom?: Record<string, CustomProviderDef>,
): { providers: string[]; evidence: string[] } {
  const keywords: [string, RegExp][] = [
    ...MCP_PROVIDER_KEYWORDS,
    ...Object.entries(custom ?? {}).flatMap(([id, def]): [string, RegExp][] =>
      (def.mcpKeywords ?? []).map((k) => [id, new RegExp(escapeRegExp(k), "i")]),
    ),
  ];
  const hits = new Map<string, string[]>();
  const scan = (path: string, label: string) => {
    const content = readCapped(path);
    if (!content) return;
    for (const [provider, re] of keywords) {
      if (re.test(content)) {
        const arr = hits.get(provider) ?? [];
        if (!arr.includes(label)) arr.push(label);
        hits.set(provider, arr);
      }
    }
  };
  for (const rel of MCP_CONFIG_FILES) scan(join(cwd, rel), rel);
  for (const rel of HOME_MCP_FILES) scan(join(home, rel), `~/${rel}`);
  for (const entry of (env["MCP_SERVERS"] ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
    for (const [provider, re] of keywords) {
      if (re.test(entry)) {
        const arr = hits.get(provider) ?? [];
        const label = `MCP_SERVERS=${entry}`;
        if (!arr.includes(label)) arr.push(label);
        hits.set(provider, arr);
      }
    }
  }
  return {
    providers: [...hits.keys()],
    evidence: [...hits.entries()].map(([p, labels]) => `${p} MCP in ${labels.join(", ")}`),
  };
}

/**
 * PATH lookup without a shell (Bun does not propagate runtime process.env.PATH
 * mutations to execSync, and `command -v` is shell-dependent).
 */
export function resolveBin(bin: string, searchPath: string = process.env["PATH"] ?? ""): string | null {
  if (bin.includes("/")) {
    try { accessSync(bin, constants.X_OK); return bin; }
    catch { return null; }
  }
  for (const dir of searchPath.split(delimiter).filter(Boolean)) {
    const full = join(dir, bin);
    try { accessSync(full, constants.X_OK); return full; }
    catch { /* next */ }
  }
  return null;
}

export function binExists(bin: string, searchPath?: string): boolean {
  return resolveBin(bin, searchPath) !== null;
}

export function binVersion(bin: string, searchPath?: string): string | null {
  const full = resolveBin(bin, searchPath);
  if (!full) return null;
  try {
    const out = sh(`${shellQuote(full)} --version`, { shouldSilenceStderr: true, timeoutMs: 5000 });
    const first = out.split("\n")[0] ?? "";
    return first.slice(0, 80) || null;
  } catch {
    return null;
  }
}

export interface CliProbe {
  /** provider → found binaries */
  bins: Record<string, string[]>;
  /** binary → version string */
  versions: Record<string, string>;
  evidence: string[];
}

export function probeClis(
  providers: string[],
  opts: { path?: string; custom?: Record<string, CustomProviderDef> } = {},
): CliProbe {
  const bins: Record<string, string[]> = {};
  const versions: Record<string, string> = {};
  const evidence: string[] = [];
  for (const provider of providers) {
    const found: string[] = [];
    for (const bin of cliCandidates(provider, opts.custom)) {
      if (binExists(bin, opts.path)) {
        found.push(bin);
        const v = binVersion(bin, opts.path);
        if (v) versions[bin] = v;
      }
    }
    bins[provider] = found;
    if (found.length > 0) {
      evidence.push(
        `${provider} CLI: ${found.map((b) => (versions[b] ? `${b} (${versions[b]})` : b)).join(", ")}`,
      );
    }
  }
  return { bins, versions, evidence };
}

/** One-shot probe used by detection + init. */
export function probeExisting(
  cwd: string,
  providers = ["linear", "jira", "github-issues"],
  custom?: Record<string, CustomProviderDef>,
): { mcpProviders: string[]; mcpEvidence: string[]; cli: CliProbe } {
  const all = [...new Set([...providers, ...Object.keys(custom ?? {})])];
  const mcp = probeMcpConfigs(cwd, effectiveHome(), process.env, custom);
  return { mcpProviders: mcp.providers, mcpEvidence: mcp.evidence, cli: probeClis(all, { custom }) };
}
