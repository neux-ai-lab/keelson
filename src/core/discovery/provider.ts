// Ticket provider detection (§5): multi-signal, never single-keyword.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { sh } from "@/core/shell.ts";
import type { Detection } from "@/core/models.ts";
import type { CustomProviderDef } from "@/core/config/schema.ts";
import { binExists } from "./existing.ts";

export interface ProviderSignals {
  cwd: string;
  env?: NodeJS.ProcessEnv;
  mcpAvailable?: string[]; // e.g. ["linear","jira","github-issues"] (normalized keys)
  configProvider?: string;
  custom?: Record<string, CustomProviderDef>;
}

const LINEAR_BRANCH = /\b([A-Z]{2,10}-\d+)\b/;
const JIRA_HINT = /(atlassian|jira\.)/i;
const LINEAR_HINT = /linear\.app/i;

function safeRead(p: string): string {
  try { return readFileSync(p, "utf8"); } catch { return ""; }
}

function gitText(cwd: string): { branches: string; log: string; remotes: string } {
  let branches = "", log = "", remotes = "";
  try { branches = sh("git branch -a", { cwd, shouldSilenceStderr: true, timeoutMs: 5000 }); } catch { /* not a git repo */ }
  try { log = sh("git log --oneline -30", { cwd, shouldSilenceStderr: true, timeoutMs: 5000 }); } catch { /* ignore */ }
  try { remotes = sh("git remote -v", { cwd, shouldSilenceStderr: true, timeoutMs: 5000 }); } catch { /* ignore */ }
  return { branches, log, remotes };
}

function docText(cwd: string): string {
  let out = "";
  for (const f of ["README.md", "CONTRIBUTING.md", "AGENTS.md", "CLAUDE.md", "docs/README.md"]) {
    const p = join(cwd, f);
    if (existsSync(p)) out += "\n" + safeRead(p);
  }
  return out;
}

function cliExists(bin: string): boolean {
  return binExists(bin);
}

export function detectProviders(opts: ProviderSignals): Detection[] {
  const { cwd, env = process.env, mcpAvailable = [], configProvider, custom = {} } = opts;
  const g = gitText(cwd);
  const docs = docText(cwd);
  const combined = `${g.branches}\n${g.log}\n${g.remotes}\n${docs}`;
  const results: Detection[] = [];

  // --- Linear ---
  {
    let score = 0; const ev: string[] = [];
    if (LINEAR_HINT.test(combined)) { score += 0.35; ev.push("existing Linear issue references (linear.app URLs)"); }
    if (LINEAR_BRANCH.test(g.branches) || LINEAR_BRANCH.test(g.log)) {
      // team-key pattern alone is weak; needs corroboration
      score += 0.15; ev.push("branch/commit ticket-key pattern (e.g. AUTH-123)");
    }
    if (env["LINEAR_API_KEY"] || env["LINEAR_TOKEN"]) { score += 0.4; ev.push("LINEAR_API_KEY env present"); }
    if (mcpAvailable.includes("linear")) { score += 0.35; ev.push("Linear MCP server configured"); }
    if (cliExists("linear")) { score += 0.2; ev.push("linear CLI installed"); }
    if (configProvider === "linear") { score += 0.5; ev.push("project config provider=linear"); }
    if (score > 0) results.push({ kind: "provider", name: "linear", confidence: Math.min(0.99, score), evidence: ev });
  }
  // --- Jira ---
  {
    let score = 0; const ev: string[] = [];
    if (JIRA_HINT.test(combined)) { score += 0.35; ev.push("existing Jira references (atlassian/jira URLs)"); }
    if (/\b([A-Z]{2,10}-\d+)\b/.test(g.branches) && /jira/i.test(combined)) { score += 0.25; ev.push("Jira-style keys + jira mention"); }
    if (env["JIRA_API_TOKEN"] || env["JIRA_URL"] || env["ATLASSIAN_API_TOKEN"]) { score += 0.4; ev.push("Jira env present"); }
    if (mcpAvailable.includes("jira") || mcpAvailable.includes("atlassian")) { score += 0.35; ev.push("Jira MCP server configured"); }
    if (cliExists("jira") || cliExists("acli")) { score += 0.2; ev.push("jira/acli CLI installed"); }
    if (configProvider === "jira") { score += 0.5; ev.push("project config provider=jira"); }
    if (score > 0) results.push({ kind: "provider", name: "jira", confidence: Math.min(0.99, score), evidence: ev });
  }
  // --- GitHub Issues ---
  {
    let score = 0; const ev: string[] = [];
    if (/github\.com/.test(g.remotes)) { score += 0.25; ev.push("GitHub remote"); }
    if (/#\d+/.test(g.log) || /pull\/\d+/.test(combined)) { score += 0.15; ev.push("existing #NNN / PR references"); }
    if (cliExists("gh")) { score += 0.25; ev.push("gh CLI installed"); }
    if (mcpAvailable.includes("github") || mcpAvailable.includes("github-issues")) { score += 0.2; ev.push("GitHub MCP server configured"); }
    if (existsSync(join(cwd, ".github"))) { score += 0.15; ev.push(".github/ directory"); }
    if (configProvider === "github-issues") { score += 0.5; ev.push("project config provider=github-issues"); }
    if (score > 0) results.push({ kind: "provider", name: "github-issues", confidence: Math.min(0.99, score), evidence: ev });
  }
  // --- Custom providers (config `customProviders`) ---
  for (const [id, def] of Object.entries(custom)) {
    let score = 0; const ev: string[] = [];
    const display = def.displayName ?? id;
    for (const kw of def.keywords ?? []) {
      if (kw && combined.toLowerCase().includes(kw.toLowerCase())) { score += 0.3; ev.push(`keyword "${kw}" in repo`); break; }
    }
    if (def.ticketPattern) {
      try {
        const re = new RegExp(def.ticketPattern);
        if (re.test(g.branches) || re.test(g.log)) { score += 0.25; ev.push(`ticket pattern matches branches/commits`); }
      } catch { /* validated at config load; ignore */ }
    }
    const envHit = (def.apiEnv ?? []).find((k) => env[k]);
    if (envHit) { score += 0.4; ev.push(`${envHit} env present`); }
    if (mcpAvailable.includes(id)) { score += 0.35; ev.push(`${display} MCP server configured`); }
    const cliHit = (def.cli ?? []).find(cliExists);
    if (cliHit) { score += 0.2; ev.push(`${cliHit} CLI installed`); }
    if (configProvider === id) { score += 0.5; ev.push(`project config provider=${id}`); }
    if (score > 0) results.push({ kind: "provider", name: id, confidence: Math.min(0.99, score), evidence: ev });
  }
  void readdirSync;
  return results.sort((a, b) => b.confidence - a.confidence);
}
