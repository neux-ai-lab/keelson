// Config precedence, lowest to highest (§9):
//   built-in defaults < global config < project config file
//   < instruction files (AGENTS.md/CLAUDE.md < skills < commands) < env < flags
// What the team wrote down for its agents wins over the config file.
import type { ProjectConfig, TransportPriority } from "@/core/config/schema.ts";
import { CONFIG_VERSION, configLayerSchema, isTransportKind, normalizeConfig } from "@/core/config/schema.ts";

const ENV_MAP: [string, (c: ProjectConfig, v: string) => void][] = [
  ["KEELSON_PROVIDER", (c, v) => { c.provider = v; }],
  ["KEELSON_TRANSPORT", (c, v) => { if (isTransportKind(v)) c.transport = v; }],
  ["KEELSON_HOST", (c, v) => { c.repository = { ...(c.repository ?? {}), host: v }; }],
  ["KEELSON_BASE", (c, v) => { c.repository = { ...(c.repository ?? {}), defaultBase: v }; }],
  ["KEELSON_MODEL", (c, v) => { c.model = { ...(c.model ?? {}), default: v }; }],
  ["KEELSON_BRANCH_FORMAT", (c, v) => { c.branch = { ...(c.branch ?? {}), format: v }; }],
];

export interface ExplicitOverrides {
  provider?: string;
  transport?: string;
  host?: string;
  base?: string;
  model?: string;
  branchFormat?: string;
  /** Parsed `--config key=value` flags (see `parseConfigSets`). */
  sets?: ConfigLayer;
}

export type ConfigLayer = Partial<ProjectConfig>;

/**
 * Layers are merged raw and normalized once at the end. Normalizing each layer
 * first would fill in defaults (provider `generic`, transport `cli`, …) that then
 * overwrite the real values of the layer below — the global config would never win.
 */
export function mergeLayer(lower: ConfigLayer, upper: ConfigLayer | null | undefined): ConfigLayer {
  if (!upper) return lower;
  const out: ConfigLayer = { ...lower };
  for (const [key, value] of Object.entries(upper) as [keyof ProjectConfig, unknown][]) {
    if (value !== undefined) (out as Record<string, unknown>)[key] = value;
  }
  // Nested sections merge field by field; a section neither side sets stays absent.
  if (lower.repository || upper.repository) out.repository = { ...lower.repository, ...upper.repository };
  if (lower.branch || upper.branch) out.branch = { ...lower.branch, ...upper.branch };
  if (lower.pullRequest || upper.pullRequest) out.pullRequest = { ...lower.pullRequest, ...upper.pullRequest };
  if (lower.commit || upper.commit) out.commit = { ...lower.commit, ...upper.commit };
  if (lower.model || upper.model) {
    out.model = { ...lower.model, ...upper.model, aliases: { ...lower.model?.aliases, ...upper.model?.aliases } };
  }
  if (lower.customProviders || upper.customProviders) {
    out.customProviders = { ...lower.customProviders, ...upper.customProviders };
  }
  return out;
}

export function applyEnv(base: ConfigLayer, env: NodeJS.ProcessEnv = process.env): ConfigLayer {
  const out = structuredClone(base) as ProjectConfig;
  for (const [key, fn] of ENV_MAP) {
    const v = env[key];
    if (v !== undefined && v !== "") fn(out, v);
  }
  // `KEELSON_CONFIG` carries `key=value` lines: how `commit` hands its
  // `--config` flags to the commit-msg hook, which runs without them.
  const sets = env["KEELSON_CONFIG"];
  if (sets) Object.assign(out, mergeLayer(out, parseConfigSets(sets.split("\n")).layer));
  const prio = env["KEELSON_TRANSPORT_PRIORITY"];
  if (prio) {
    const parts: TransportPriority = prio.split(",").map((s) => s.trim()).filter(isTransportKind);
    if (parts.length > 0) out.transportPriority = parts;
  }
  return out;
}

export function applyExplicit(base: ConfigLayer, o: ExplicitOverrides): ConfigLayer {
  const out: ConfigLayer = structuredClone(base);
  if (o.provider) out.provider = o.provider;
  if (isTransportKind(o.transport)) out.transport = o.transport;
  if (o.host) out.repository = { ...(out.repository ?? {}), host: o.host };
  if (o.base) out.repository = { ...(out.repository ?? {}), defaultBase: o.base };
  if (o.model) out.model = { ...(out.model ?? {}), default: o.model };
  if (o.branchFormat) out.branch = { ...(out.branch ?? {}), format: o.branchFormat };
  return o.sets ? mergeLayer(out, o.sets) : out;
}

export interface ResolveConfigOptions {
  global: ConfigLayer | null;
  project: ConfigLayer | null;
  /** Merged `keelson` blocks from AGENTS.md, CLAUDE.md, skills and commands. */
  instructions?: ConfigLayer | null;
  env?: NodeJS.ProcessEnv;
  explicit?: ExplicitOverrides;
  defaults?: ConfigLayer;
}

/**
 * global → project → env → explicit, WITHOUT defaults. A field is set here only
 * if someone actually configured it, so callers can tell "configured" from
 * "defaulted" and let detection fill the gap.
 */
export function mergeConfigLayers(opts: ResolveConfigOptions): ConfigLayer {
  const { global, project, instructions, env, explicit, defaults } = opts;
  let merged = mergeLayer(mergeLayer(mergeLayer(defaults ?? {}, global), project), instructions);
  merged = applyEnv(merged, env ?? process.env);
  if (explicit) merged = applyExplicit(merged, explicit);
  return merged;
}

/** global → project → env → explicit, with defaults filled in. */
export function resolveConfig(opts: ResolveConfigOptions): ProjectConfig {
  return normalizeConfig({ ...mergeConfigLayers(opts), version: CONFIG_VERSION });
}

function setPath(target: Record<string, unknown>, path: string[], value: unknown): void {
  const [head, ...tail] = path;
  if (head === undefined) return;
  if (tail.length === 0) { target[head] = value; return; }
  const child = target[head];
  const next = typeof child === "object" && child !== null ? (child as Record<string, unknown>) : {};
  target[head] = next;
  setPath(next, tail, value);
}

/**
 * `commit.allowBody=true`, `commit.types=["feat","fix"]`, `pullRequest.titleFormat={summary}`.
 * Values are JSON when they parse as JSON, else plain strings. The result is
 * validated as a whole; an invalid set is reported and dropped.
 */
export function parseConfigSets(sets: string[]): { layer: ConfigLayer; errors: string[] } {
  const raw: Record<string, unknown> = {};
  const errors: string[] = [];
  for (const entry of sets) {
    const index = entry.indexOf("=");
    if (index <= 0) {
      if (entry.trim()) errors.push(`--config "${entry}" must look like key=value`);
      continue;
    }
    const value = entry.slice(index + 1);
    let parsed: unknown = value;
    try { parsed = JSON.parse(value); } catch { /* a plain string */ }
    setPath(raw, entry.slice(0, index).trim().split("."), parsed);
  }
  const result = configLayerSchema.safeParse(raw);
  if (result.success) return { layer: result.data, errors };
  return { layer: {}, errors: [...errors, ...result.error.issues.map((i) => `--config ${i.path.join(".")}: ${i.message}`)] };
}
