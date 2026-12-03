import { mergeLayer, parseConfigSets } from "@/core/config/precedence.ts";
import type { GlobalFlags } from "@/cli/args.ts";
import { flag, hasFlag, out, outJson } from "@/cli/args.ts";
import { fileLevelConfig, loadCtx } from "@/cli/context.ts";
import { cmdConfigChange, isConfigChangeMode } from "@/cli/config-change.ts";
import { loadProjectConfig, saveProjectConfig } from "@/core/config/store.ts";
import type { CustomProviderDef, TransportPriority } from "@/core/config/schema.ts";
import { isProviderFamily, isTransportKind, normalizeConfig, validateConfig } from "@/core/config/schema.ts";
import { listProviders } from "@/providers/types.ts";
import { generateIntegrations } from "@/integrations/generate.ts";
import { readSync } from "node:fs";

function prompt(q: string): string {
  process.stdout.write(q);
  try {
    const b = Buffer.alloc(4096);
    const bytes = readSync(0, b, 0, 4096, null);
    return b.subarray(0, bytes).toString("utf8").trim();
  } catch { return ""; }
}

function splitList(v: string | undefined): string[] {
  return (v ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

export async function cmdConfigure(globals: GlobalFlags, rest: string[]): Promise<void> {
  if (isConfigChangeMode(rest)) return cmdConfigChange(globals, rest);
  const ctx = loadCtx(globals);
  const stored = loadProjectConfig(ctx.cwd);
  // Never the effective config: that would write instruction-file overrides into the file.
  const base = stored.config ?? fileLevelConfig(ctx.cwd);

  const isGetMode = hasFlag(rest, "--get");
  const isJson = globals.isJson;

  // --- provider registry: list / add / remove ("por si se usa otro sistema") ---
  if (hasFlag(rest, "--list-providers")) {
    const rows = listProviders(ctx.config.customProviders);
    if (isJson) { outJson(rows.map((r) => ({ ...r, current: r.id === ctx.config.provider }))); return; }
    out(globals, "Providers:");
    for (const r of rows) {
      const cur = r.id === ctx.config.provider ? " (current)" : "";
      const tag = r.isBuiltin ? "builtin" : "custom";
      out(globals, `- ${r.id} — ${r.displayName} [${tag}]${cur}`);
    }
    return;
  }

  const removeId = flag(rest, "--remove-provider");
  if (removeId) {
    const next0 = normalizeConfig(structuredClone(base));
    const customs = { ...(next0.customProviders ?? {}) };
    if (!customs[removeId]) {
      out(globals, `Unknown custom provider: ${removeId}`);
      process.exitCode = 2;
      return;
    }
    delete customs[removeId];
    if (Object.keys(customs).length > 0) next0.customProviders = customs;
    else delete next0.customProviders;
    const notes: string[] = [`removed provider ${removeId}`];
    if (next0.provider === removeId) { next0.provider = "generic"; notes.push("current provider reset to generic"); }
    persist(globals, ctx.cwd, next0, isJson, [["provider", notes.join("; ")]], rest);
    return;
  }

  const addId = flag(rest, "--add-provider");
  if (addId) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(addId)) {
      out(globals, `Invalid provider id "${addId}" (use lowercase slug, e.g. youtrack)`);
      process.exitCode = 2;
      return;
    }
    const isInteractive = !hasFlag(rest, "--yes", "-y");
    const ask = (q: string, dflt: string, f: string | undefined): string => {
      if (f !== undefined) return f;
      if (!isInteractive) return dflt;
      const ans = prompt(`${q} [${dflt}]: `).trim();
      return ans || dflt;
    };
    const displayName = ask("Display name", addId, flag(rest, "--display-name"));
    const type = ask("Operation family (linear/jira/github-issues/generic)", "generic", flag(rest, "--type"));
    if (!isProviderFamily(type)) {
      out(globals, `Invalid type "${type}" (linear|jira|github-issues|generic)`);
      process.exitCode = 2;
      return;
    }
    const def: CustomProviderDef = { displayName, type };
    const cli = splitList(isInteractive && flag(rest, "--cli") === undefined ? prompt(`CLI binaries (comma, empty=none): `) : flag(rest, "--cli"));
    if (cli.length > 0) def.cli = cli;
    const apiEnv = splitList(isInteractive && flag(rest, "--api-env") === undefined ? prompt(`API token env vars (comma, empty=none): `) : flag(rest, "--api-env"));
    if (apiEnv.length > 0) def.apiEnv = apiEnv;
    const mcpKw = splitList(isInteractive && flag(rest, "--mcp-keyword") === undefined ? prompt(`MCP keywords (comma, empty=none): `) : flag(rest, "--mcp-keyword"));
    if (mcpKw.length > 0) def.mcpKeywords = mcpKw;
    const kws = splitList(isInteractive && flag(rest, "--keyword") === undefined ? prompt(`Repo keywords for detection (comma, empty=none): `) : flag(rest, "--keyword"));
    if (kws.length > 0) def.keywords = kws;
    const ticketPattern = isInteractive && flag(rest, "--ticket-pattern") === undefined
      ? prompt(`Ticket pattern regex (empty=none, e.g. \\b(YT-\\d+)\\b): `).trim()
      : (flag(rest, "--ticket-pattern") ?? "");
    if (ticketPattern) {
      try { new RegExp(ticketPattern); def.ticketPattern = ticketPattern; }
      catch { out(globals, `Invalid regex: ${ticketPattern}`); process.exitCode = 2; return; }
    }
    const next0 = normalizeConfig(structuredClone(base));
    next0.customProviders = { ...(next0.customProviders ?? {}), [addId]: def };
    let hasSwitched = false;
    if (hasFlag(rest, "--set")) { next0.provider = addId; hasSwitched = true; }
    else if (hasFlag(rest, "--no-set")) { /* register only */ }
    else if (isInteractive) {
      const ans = prompt(`Use ${addId} as current provider? [Y/n]: `).trim().toLowerCase();
      if (ans !== "n" && ans !== "no") { next0.provider = addId; hasSwitched = true; }
    }
    persist(globals, ctx.cwd, next0, isJson,
      [[`customProviders.${addId}`, "added"], ...(hasSwitched ? [["provider", addId] as [string, string]] : [])], rest);
    return;
  }

  const next = normalizeConfig(structuredClone(base));
  const changed: [string, string][] = [];
  const set = (label: string, fn: () => string | undefined) => {
    const v = fn();
    if (v !== undefined) { changed.push([label, v]); }
  };

  const provider = flag(rest, "--provider") ?? globals.provider;
  const transport = flag(rest, "--transport") ?? globals.transport;
  const host = flag(rest, "--host") ?? globals.host;
  const model = flag(rest, "--model") ?? globals.model;
  const baseBranch = flag(rest, "--base");
  const branchFormat = flag(rest, "--branch-format");
  const priority = flag(rest, "--transport-priority");
  const harnesses = flag(rest, "--harness", "--harnesses");

  if (provider) { next.provider = provider; changed.push(["provider", provider]); }
  if (isTransportKind(transport)) { next.transport = transport; changed.push(["transport", transport]); }
  if (host) { next.repository = { ...(next.repository ?? {}), host }; changed.push(["host", host]); }
  if (model) { next.model = { ...(next.model ?? {}), default: model }; changed.push(["model", model]); }
  if (baseBranch) { next.repository = { ...(next.repository ?? {}), defaultBase: baseBranch }; changed.push(["base", baseBranch]); }
  if (branchFormat) { next.branch = { ...(next.branch ?? {}), format: branchFormat }; changed.push(["branch.format", branchFormat]); }
  if (priority) {
    const parsedPriority: TransportPriority = priority.split(",").map((s) => s.trim()).filter(isTransportKind);
    next.transportPriority = parsedPriority;
    changed.push(["transportPriority", priority]);
  }
  if (harnesses) {
    next.harnesses = harnesses.split(",").map((s) => s.trim()).filter(Boolean);
    changed.push(["harnesses", harnesses]);
  }
  void set;
  // Writing `next` (normalized) puts every default in the file, so nothing stays implicit.
  if (hasFlag(rest, "--fill-defaults")) changed.push(["defaults", "written to the config file"]);
  // `--config key=value` (any field, e.g. commit.allowBody=true) is written to the file.
  if (globals.configSets.length > 0) {
    const sets = parseConfigSets(globals.configSets);
    if (sets.errors.length > 0) {
      out(globals, `Invalid --config:\n- ${sets.errors.join("\n- ")}`);
      process.exitCode = 2;
      return;
    }
    Object.assign(next, normalizeConfig(mergeLayer(next, sets.layer)));
    for (const entry of globals.configSets) {
      const [key = "", ...value] = entry.split("=");
      changed.push([key, value.join("=")]);
    }
  }

  if (isGetMode || changed.length === 0) {
    if (isJson) { outJson(next); return; }
    out(globals, JSON.stringify(next, null, 2));
    return;
  }

  persist(globals, ctx.cwd, next, isJson, changed, rest);
}

function persist(
  globals: GlobalFlags,
  cwd: string,
  next: ReturnType<typeof normalizeConfig>,
  isJson: boolean,
  changed: [string, string][],
  rest: string[],
): void {
  const v = validateConfig(next);
  if (!v.isValid) {
    out(globals, `Invalid configuration:\n- ${v.errors.join("\n- ")}`);
    process.exitCode = 2;
    return;
  }
  const path = saveProjectConfig(cwd, next);
  const installHarness = flag(rest, "--install-harness");
  let installed: string[] = [];
  if (installHarness) {
    installed = generateIntegrations(cwd, installHarness === "all" ? ["codex", "claude-code", "opencode", "cursor", "gemini"] : installHarness.split(","));
  }
  if (isJson) { outJson({ path, changed, installed }); return; }
  out(globals, `Updated ${path}`);
  for (const [k, val] of changed) out(globals, `  ${k} = ${val}`);
  for (const i of installed) out(globals, `  installed ${i}`);
}
