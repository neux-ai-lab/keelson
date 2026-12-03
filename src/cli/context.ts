import type { GlobalFlags } from "./args.ts";
import { normalizeConfig } from "@/core/config/schema.ts";
import { loadGlobalConfig, loadProjectConfig } from "@/core/config/store.ts";
import type { ResolveConfigOptions } from "@/core/config/precedence.ts";
import { mergeConfigLayers, parseConfigSets, resolveConfig } from "@/core/config/precedence.ts";
import { loadInstructionConfig } from "@/core/config/instructions.ts";
import { resolveModel } from "@/core/config/model.ts";
import { detectHarnesses } from "@/core/discovery/harness.ts";
import { detectProviders } from "@/core/discovery/provider.ts";
import { detectTransports, selectTransport } from "@/core/discovery/transport.ts";
import { probeMcpConfigs, probeClis } from "@/core/discovery/existing.ts";
import { detectGitHost, currentBranch, ticketIdFromBranch } from "@/core/discovery/git.ts";
import type { ProjectConfig, TransportKind } from "@/core/config/schema.ts";
import { isTransportKind } from "@/core/config/schema.ts";
import { getTicketProvider, hasTicketProviderFor } from "@/providers/types.ts";

export interface Ctx {
  cwd: string;
  config: ProjectConfig;
  hasProjectConfig: boolean;
  harnesses: ReturnType<typeof detectHarnesses>;
  providers: ReturnType<typeof detectProviders>;
  git: ReturnType<typeof detectGitHost>;
  transports: ReturnType<typeof detectTransports>;
  selectedTransport: TransportKind;
  hasTransportFallenBack: boolean;
  transportNote?: string;
  /** What exists in this environment (MCP servers + CLI binaries). */
  existingMcp: string[];
  existingMcpEvidence: string[];
  existingCli: Record<string, string[]>;
  branch: string;
  branchTicket: string | null;
  model: ReturnType<typeof resolveModel>;
  /** Instruction files (AGENTS.md, CLAUDE.md, skills, commands) that set config. */
  configSources: string[];
  configWarnings: string[];
}

export function mcpServersFromEnv(): string[] {
  const raw = process.env["MCP_SERVERS"] ?? "";
  return raw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
}

export interface ConfigLayers extends ResolveConfigOptions {
  /** Instruction files that set config, lowest priority first. */
  sources: string[];
  warnings: string[];
}

const reportedWarnings = new Set<string>();

/**
 * Every config layer for `cwd`. Shared by `loadCtx` and the commit-msg hook so the
 * hook enforces exactly what the CLI does. Problems go to stderr (stdout may be JSON).
 */
export function configLayers(globals: GlobalFlags): ConfigLayers {
  const project = loadProjectConfig(globals.cwd);
  const instructions = loadInstructionConfig(globals.cwd);
  const sets = parseConfigSets(globals.configSets);
  const warnings = [...instructions.warnings, ...sets.errors];
  for (const warning of warnings) {
    if (reportedWarnings.has(warning)) continue;
    reportedWarnings.add(warning);
    process.stderr.write(`! config: ${warning}\n`);
  }
  return {
    global: loadGlobalConfig(),
    project: project.raw,
    instructions: instructions.layer,
    explicit: {
      provider: globals.provider,
      transport: globals.transport,
      host: globals.host,
      model: globals.model,
      sets: sets.layer,
    },
    sources: instructions.sources,
    warnings,
  };
}

/**
 * What belongs in the config FILE: global + project only. Instruction files, env and
 * flags override at run time; writing them into the file would freeze an override
 * (a CLAUDE.md rule) as if the team had configured it there.
 */
export function fileLevelConfig(cwd: string): ProjectConfig {
  return resolveConfig({ global: loadGlobalConfig(), project: loadProjectConfig(cwd).raw, env: {} });
}

/**
 * Whether tickets can actually be searched over this transport. A provider with no
 * adapters at all (generic, custom) is local tracking and works anywhere; one with
 * adapters needs one for THIS transport that reports it can search.
 */
function canSearchOver(provider: string, transport: string): boolean {
  const hasAnyAdapter = TRANSPORTS.some((t) => hasTicketProviderFor(provider, t));
  if (!hasAnyAdapter || !isTransportKind(transport)) return true;
  if (!hasTicketProviderFor(provider, transport)) return false;
  return getTicketProvider(provider, transport)?.capabilities().canFindTickets ?? false;
}

const TRANSPORTS: TransportKind[] = ["mcp", "cli", "api"];

export function loadCtx(globals: GlobalFlags): Ctx {
  const cwd = globals.cwd;
  const project = loadProjectConfig(cwd);
  const layers = configLayers(globals);
  const global = layers.global;
  // `configured` holds only what someone set; `base` also has the defaults.
  // Detection must fill the gaps in `configured`, not be masked by `base`.
  const configured = mergeConfigLayers(layers);
  const base = resolveConfig(layers);
  const harnesses = detectHarnesses(cwd);
  const harnessId = harnesses[0]?.name ?? "generic";
  const custom = { ...(global?.customProviders ?? {}), ...(project.config?.customProviders ?? {}) };
  const customOrUndef = Object.keys(custom).length > 0 ? custom : undefined;
  // Ground detection in what EXISTS: MCP servers in harness configs + CLI binaries in PATH.
  const mcpProbe = probeMcpConfigs(cwd, undefined, process.env, customOrUndef);
  const mcp = [...new Set([...mcpServersFromEnv(), ...mcpProbe.providers])];
  const cliProbe = probeClis(["linear", "jira", "github-issues", ...Object.keys(custom)], { custom: customOrUndef });
  const providers = detectProviders({ cwd, mcpAvailable: mcp, configProvider: configured.provider, custom: customOrUndef });
  const provider = configured.provider ?? providers[0]?.name ?? "generic";
  const transports = detectTransports({ provider, mcpAvailable: mcp, cliBins: cliProbe.bins, custom: customOrUndef });
  const sel = selectTransport({
    priority: base.transportPriority ?? ["mcp", "cli", "api"],
    // A transport whose adapter cannot search tickets (unwired MCP) is present but unusable.
    available: transports.filter((t) => canSearchOver(provider, t.name)),
    configured: configured.transport,
  });
  const git = detectGitHost(cwd, base.repository?.host);
  const branch = currentBranch(cwd);
  const model = resolveModel({ config: base, harness: harnessId, explicit: globals.model });
  return {
    cwd,
    config: normalizeConfig({ ...base, provider, transport: sel.selected }),
    hasProjectConfig: project.config !== null,
    harnesses,
    providers,
    git,
    transports,
    selectedTransport: sel.selected,
    hasTransportFallenBack: sel.hasFallenBack,
    transportNote: sel.reason,
    existingMcp: mcpProbe.providers,
    existingMcpEvidence: mcpProbe.evidence,
    existingCli: cliProbe.bins,
    branch,
    branchTicket: branch ? ticketIdFromBranch(branch) : null,
    model,
    configSources: layers.sources,
    configWarnings: layers.warnings,
  };
}
