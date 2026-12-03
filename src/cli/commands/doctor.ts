import type { GlobalFlags } from "@/cli/args.ts";
import { out, outJson } from "@/cli/args.ts";
import { loadCtx } from "@/cli/context.ts";
import { availabilityMark } from "@/cli/format.ts";
import { CAPABILITY_LABELS } from "@/core/capabilities.ts";
import { getTicketProvider } from "@/providers/types.ts";
import { gitProviderFor } from "@/git/providers.ts";
import { methodTable } from "@/core/discovery/transport.ts";
import type { ValidationResult } from "@/core/config/schema.ts";
import { validateConfig } from "@/core/config/schema.ts";
import { loadProjectConfig } from "@/core/config/store.ts";
import { existsSync } from "node:fs";
import { join } from "node:path";

/** Top-level sections the file leaves to built-in defaults; all should be written down. */
function missingKeys(raw: Record<string, unknown> | null): string[] {
  if (!raw) return [];
  const expected = ["provider", "transport", "transportPriority", "repository", "branch", "pullRequest", "commit", "model"];
  return expected.filter((key) => raw[key] === undefined);
}

export async function cmdDoctor(globals: GlobalFlags): Promise<void> {
  const ctx = loadCtx(globals);
  const stored = loadProjectConfig(ctx.cwd);
  const configValid: ValidationResult = stored.config
    ? validateConfig(stored.config)
    : { isValid: false, errors: stored.errors };

  const tp = getTicketProvider(ctx.config.provider ?? "generic", ctx.selectedTransport);
  const caps = tp?.capabilities();
  const git = gitProviderFor(ctx.git.name);

  if (globals.isJson) {
    outJson({
      harness: ctx.harnesses[0] ?? null,
      provider: ctx.providers[0] ?? { name: ctx.config.provider },
      transport: { selected: ctx.selectedTransport, hasFallenBack: ctx.hasTransportFallenBack, note: ctx.transportNote, available: ctx.transports },
      git: ctx.git,
      capabilities: caps,
      config: {
        isValid: configValid.isValid, errors: configValid.errors, path: stored.path,
        missingKeys: missingKeys(stored.raw), instructionSources: ctx.configSources, warnings: ctx.configWarnings,
      },
      model: ctx.model,
    });
    return;
  }

  const L: string[] = ["Keelson", ""];
  L.push("Harness");
  if (ctx.harnesses.length === 0) L.push("✗ none detected");
  else for (const h of ctx.harnesses) L.push(`✓ ${h.name} (${Math.round(h.confidence * 100)}%)`);
  L.push("", "Ticket provider");
  if (ctx.providers[0]) {
    const cur = ctx.providers[0].name === ctx.config.provider ? " (current)" : ` (current: ${ctx.config.provider})`;
    L.push(`✓ ${ctx.providers[0].name}${cur}`);
  } else L.push(`○ ${ctx.config.provider} (from config)`);
  const customs = ctx.config.customProviders ?? {};
  if (Object.keys(customs).length > 0) {
    L.push("Custom providers:");
    for (const [id, def] of Object.entries(customs)) {
      L.push(`• ${id} — ${def.displayName ?? id} (type: ${def.type ?? "generic"})${id === ctx.config.provider ? " (current)" : ""}`);
    }
  }
  L.push("", "Transport");
  for (const row of methodTable(ctx.config.provider ?? "generic", ctx.transports, process.env, ctx.config.customProviders)) {
    const mark = availabilityMark(row.method === ctx.selectedTransport, row.isAvailable);
    const sel = row.method === ctx.selectedTransport ? " (selected)" : "";
    L.push(`${mark} ${row.method}${sel} — ${row.isAvailable || row.method === ctx.selectedTransport ? row.evidence : row.hint || row.evidence}`);
  }
  if (ctx.hasTransportFallenBack && ctx.transportNote) L.push(`! fallback: ${ctx.transportNote}`);
  if (ctx.existingMcpEvidence.length > 0) L.push(`Existing MCP: ${ctx.existingMcpEvidence.join("; ")}`);
  L.push("", "Git");
  L.push(`✓ ${ctx.git.name} (${git.crNoun()})`);
  L.push("", "Capabilities");
  if (caps) {
    for (const [k, label] of Object.entries(CAPABILITY_LABELS)) {
      L.push(`${caps[k as keyof typeof caps] ? "✓" : "✗"} ${label}`);
    }
  } else L.push("✗ no provider adapter");
  L.push("", "Model");
  L.push(`✓ ${ctx.model.requested} → ${ctx.model.resolved}`);
  if (ctx.model.warning) L.push(`! ${ctx.model.warning}`);
  L.push("", "Configuration");
  L.push(configValid.isValid ? "✓ Valid" : `✗ ${configValid.errors.join("; ")}`);
  const missing = missingKeys(stored.raw);
  if (stored.raw && missing.length > 0) {
    L.push(`! not written in the file: ${missing.join(", ")} — run: keelson configure --fill-defaults`);
  }
  if (ctx.configSources.length > 0) {
    L.push("Overridden by instruction files (these win over the config file):");
    for (const source of ctx.configSources) L.push(`• ${source}`);
  }
  for (const warning of ctx.configWarnings) L.push(`! ${warning}`);
  L.push("", "Harness integration");
  const checks: [string, string][] = [
    ["codex", ".codex/skills/keelson/SKILL.md"],
    ["claude-code", ".claude/skills/keelson/SKILL.md"],
    ["opencode", ".opencode/skills/keelson/SKILL.md"],
    ["cursor", ".cursor/rules/keelson.mdc"],
    ["gemini", ".gemini/skills/keelson/SKILL.md"],
  ];
  let hasAnyIntegration = false;
  for (const [name, rel] of checks) {
    if (existsSync(join(ctx.cwd, rel))) { L.push(`✓ ${name} (${rel})`); hasAnyIntegration = true; }
  }
  if (!hasAnyIntegration) L.push("○ none installed (run keelson init)");
  out(globals, L.join("\n") + "\n");
}
