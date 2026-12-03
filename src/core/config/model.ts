// Model selection: --model flag + config + env, default = most economical via `economy` alias.
import type { ProjectConfig } from "./schema.ts";

/** Cheapest-known defaults per harness. Overridable via config model.aliases. */
export const ECONOMY_DEFAULTS: Record<string, string> = {
  codex: "gpt-5-mini",
  "claude-code": "haiku",
  opencode: "opencode/small",
  cursor: "cursor-small",
  gemini: "gemini-flash-lite",
  generic: "economy",
  _fallback: "economy",
};

export interface ResolvedModel {
  requested: string;
  resolved: string;
  harness: string;
  isAlias: boolean;
  warning?: string;
}

export function resolveModel(opts: { config: ProjectConfig; harness: string; explicit?: string }): ResolvedModel {
  const requested = opts.explicit ?? opts.config.model?.default ?? process.env["KEELSON_MODEL"] ?? "economy";
  const aliases = opts.config.model?.aliases ?? {};
  const harness = opts.harness ?? "generic";

  // Concrete ID (not a known alias)? pass through.
  if (!(requested in aliases) && !["economy", "balanced", "capable"].includes(requested)) {
    return { requested, resolved: requested, harness, isAlias: false };
  }
  const table = aliases[requested] ?? {};
  const perHarness = table[harness] ?? table["_fallback"];
  if (perHarness) return { requested, resolved: perHarness, harness, isAlias: true };
  // Built-in economy fallback
  if (requested === "economy") {
    const builtin = ECONOMY_DEFAULTS[harness] ?? ECONOMY_DEFAULTS["_fallback"] ?? requested;
    return { requested, resolved: builtin, harness, isAlias: true };
  }
  return {
    requested, resolved: requested, harness, isAlias: true,
    warning: `alias "${requested}" has no mapping for harness "${harness}"; passing through`,
  };
}

export function describeModel(r: ResolvedModel): string {
  if (r.requested === r.resolved) return r.resolved;
  return `${r.requested} → ${r.resolved} (${r.harness})`;
}
