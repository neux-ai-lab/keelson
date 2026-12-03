// Transport detection + fallback (§6, §7). Provider and transport are orthogonal.
// Grounded in what EXISTS: MCP config files + PATH binaries (see existing.ts), not assumptions.
import type { Detection } from "@/core/models.ts";
import { cliCandidates, binExists } from "./existing.ts";
import type { CustomProviderDef, TransportKind } from "@/core/config/schema.ts";
import { isTransportKind } from "@/core/config/schema.ts";

export type { TransportKind } from "@/core/config/schema.ts";

export interface TransportSignals {
  provider: string;
  mcpAvailable?: string[];
  env?: NodeJS.ProcessEnv;
  preferred?: TransportKind[];
  /** Pre-probed CLI binaries per provider (from existing.ts). Falls back to live PATH probe. */
  cliBins?: Record<string, string[]>;
  /** User-defined custom providers (config `customProviders`). */
  custom?: Record<string, CustomProviderDef>;
}

function cliExists(bin: string): boolean {
  return binExists(bin);
}

/** Normalize MCP keys: "github" and "github-issues" both serve the github-issues provider. */
function mcpServes(provider: string, mcpAvailable: string[]): boolean {
  const set = new Set(mcpAvailable.map((s) => s.toLowerCase()));
  if (provider === "github-issues") return set.has("github-issues") || set.has("github");
  return set.has(provider);
}

const PROVIDER_API_ENV: Record<string, string[]> = {
  linear: ["LINEAR_API_KEY", "LINEAR_TOKEN"],
  jira: ["JIRA_API_TOKEN", "JIRA_URL"],
  "github-issues": ["GH_TOKEN", "GITHUB_TOKEN"],
  generic: [],
};

export function detectTransports(opts: TransportSignals): Detection[] {
  const { provider, mcpAvailable = [], env = process.env, cliBins, custom } = opts;
  const out: Detection[] = [];
  // MCP — only when a matching server actually exists in harness configs / env
  {
    const ev: string[] = [];
    let score = 0;
    if (mcpServes(provider, mcpAvailable)) { score = 0.9; ev.push(`${provider} MCP server configured`); }
    if (score > 0) out.push({ kind: "transport", name: "mcp", confidence: score, evidence: ev });
  }
  // CLI — only when a provider binary actually exists in PATH
  {
    const candidates = cliCandidates(provider, custom);
    const found = cliBins?.[provider] ?? candidates.filter(cliExists);
    if (found.length > 0) out.push({ kind: "transport", name: "cli", confidence: 0.85, evidence: [`${found.join(", ")} CLI installed`] });
  }
  // API (env token present → usable; otherwise "possible but unconfigured")
  {
    const keys = [...(PROVIDER_API_ENV[provider] ?? []), ...(custom?.[provider]?.apiEnv ?? [])];
    const present = keys.filter((k) => env[k]);
    if (present.length > 0) out.push({ kind: "transport", name: "api", confidence: 0.85, evidence: [`API token env present (${present.join(",")})`] });
    else out.push({ kind: "transport", name: "api", confidence: 0.4, evidence: ["API always possible (needs token)"] });
  }
  return out.sort((a, b) => b.confidence - a.confidence);
}

/** True when the user should be asked which method to use: fallback happened,
 *  nothing confident found, or two methods are too close to call. */
export function needsTransportChoice(transports: Detection[], hasFallenBack: boolean): boolean {
  if (hasFallenBack) return true;
  const top = transports[0];
  if (!top || top.confidence < 0.6) return true;
  const second = transports[1];
  if (second && top.confidence - second.confidence < 0.15) return true;
  return false;
}

export interface MethodStatus {
  method: TransportKind;
  isAvailable: boolean;
  evidence: string;
  hint: string;
}

/** Human-friendly per-method status for prompts and doctor output. */
export function methodTable(
  provider: string,
  transports: Detection[],
  env: NodeJS.ProcessEnv = process.env,
  custom?: Record<string, CustomProviderDef>,
): MethodStatus[] {
  const byName = new Map(transports.map((t) => [t.name, t]));
  const tokenKeys = [...(PROVIDER_API_ENV[provider] ?? []), ...(custom?.[provider]?.apiEnv ?? [])];
  const presentTokens = tokenKeys.filter((k) => env[k]);
  const cliHint = `install ${cliCandidates(provider, custom).join(" or ") || "a CLI"} for ${provider}`;
  const rows: MethodStatus[] = [];
  const mcp = byName.get("mcp");
  rows.push({
    method: "mcp",
    isAvailable: !!mcp && mcp.confidence >= 0.5,
    evidence: mcp?.evidence.join(", ") ?? "no matching MCP server in harness configs",
    hint: mcp ? "" : "configure MCP server in .mcp.json / MCP_SERVERS",
  });
  const cli = byName.get("cli");
  rows.push({
    method: "cli",
    isAvailable: !!cli && cli.confidence >= 0.5,
    evidence: cli?.evidence.join(", ") ?? "binary not in PATH",
    hint: cli ? "" : cliHint,
  });
  const api = byName.get("api");
  const isApiUsable = !!api && api.confidence >= 0.5 && presentTokens.length > 0;
  rows.push({
    method: "api",
    isAvailable: isApiUsable,
    evidence: presentTokens.length > 0 ? `token present (${presentTokens.join(", ")})` : `needs ${tokenKeys.join(" or ") || "token"}`,
    hint: presentTokens.length > 0 ? "" : `export ${tokenKeys[0] ?? "TOKEN"}`,
  });
  return rows;
}

export function selectTransport(opts: {
  priority: TransportKind[];
  available: Detection[];
  configured?: string;
  threshold?: number;
}): { selected: TransportKind; hasFallenBack: boolean; reason?: string } {
  const { priority, available, configured, threshold = 0.5 } = opts;
  const avail = new Map(available.filter((d) => d.confidence >= threshold).map((d) => [d.name, d]));
  const order: TransportKind[] = [
    ...(isTransportKind(configured) ? [configured] : []),
    ...priority,
  ];
  const seen = new Set<string>();
  for (const t of order) {
    if (seen.has(t)) continue;
    seen.add(t);
    if (avail.has(t)) {
      const hasFallenBack = configured !== undefined && t !== configured;
      return {
        selected: t,
        hasFallenBack,
        reason: hasFallenBack ? `${configured} unavailable, fell back to ${t}` : undefined,
      };
    }
  }
  // Last resort: first available regardless of threshold, else api
  const best = available[0];
  if (best && isTransportKind(best.name)) {
    return { selected: best.name, hasFallenBack: true, reason: "no transport above threshold; using best guess" };
  }
  return { selected: "api", hasFallenBack: true, reason: "nothing detected; defaulting to api" };
}
