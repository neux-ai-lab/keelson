import { setUpConventions } from "@/cli/init-conventions.ts";
import { existsSync, readFileSync, readSync } from "node:fs";
import type { GlobalFlags } from "@/cli/args.ts";
import { flag, hasFlag, out, outJson } from "@/cli/args.ts";
import { fileLevelConfig, loadCtx, mcpServersFromEnv } from "@/cli/context.ts";
import { availabilityMark } from "@/cli/format.ts";
import type { TransportKind } from "@/core/config/schema.ts";
import { DEFAULT_CONFIG, isTransportKind, normalizeConfig } from "@/core/config/schema.ts";
import { saveProjectConfig } from "@/core/config/store.ts";
import { detectTransports, selectTransport, needsTransportChoice, methodTable } from "@/core/discovery/transport.ts";
import { generateIntegrations } from "@/integrations/generate.ts";

function prompt(q: string): string {
  process.stdout.write(q);
  try {
    const b = Buffer.alloc(4096);
    const bytes = readSync(0, b, 0, 4096, null);
    return b.subarray(0, bytes).toString("utf8").trim();
  } catch { return ""; }
}

export async function cmdInit(globals: GlobalFlags, rest: string[]): Promise<void> {
  const ctx = loadCtx(globals);
  const isNonInteractive = hasFlag(rest, "--yes", "-y");
  const shouldOutputJson = globals.isJson;
  const onlyHarness = flag(rest, "--harness");
  const shouldInstallAllHarnesses = hasFlag(rest, "--all-harnesses");

  if (!shouldOutputJson) out(globals, "Scanning repository...\n");

  // 1-4. detections
  const harnessList = ctx.harnesses.length > 0 ? ctx.harnesses : [{ kind: "harness" as const, name: "generic", confidence: 0.2, evidence: ["no harness signals"] }];
  const provider = ctx.providers[0] ?? { kind: "provider" as const, name: "generic", confidence: 0.2, evidence: ["default"] };

  if (!shouldOutputJson) {
    out(globals, "Harness:");
    for (const h of harnessList) out(globals, `✓ ${h.name} (${Math.round(h.confidence * 100)}%) — ${h.evidence.join(", ")}`);
    out(globals, `\nTicket provider:\n✓ ${provider.name} (${Math.round(provider.confidence * 100)}%) — ${provider.evidence.join(", ")}`);
    if (ctx.existingMcpEvidence.length > 0) {
      out(globals, "\nExisting MCP servers:");
      for (const e of ctx.existingMcpEvidence) out(globals, `• ${e}`);
    }
    const cliFound = Object.entries(ctx.existingCli).filter(([, bins]) => bins.length > 0);
    if (cliFound.length > 0) {
      out(globals, "\nExisting CLIs:");
      for (const [p, bins] of cliFound) out(globals, `• ${p}: ${bins.join(", ")}`);
    }
    out(globals, `\nGit provider:\n✓ ${ctx.git.name}`);
    out(globals, `\nModel:\n✓ ${ctx.model.requested} → ${ctx.model.resolved}`);
  }

  // 5-6. ask only what we can't determine
  let providerId = provider.name;
  let transport: TransportKind = ctx.selectedTransport;
  const host = ctx.git.name;
  const modelDefault = ctx.model.requested;
  let harnessIds = harnessList.map((h) => h.name).filter((h) => h !== "generic");

  if (!isNonInteractive) {
    if (provider.confidence < 0.5) {
      const ans = prompt(`Ticket provider [${providerId}] (linear/jira/github-issues/generic): `);
      if (ans.trim()) providerId = ans.trim();
    }
    if (harnessIds.length === 0) {
      const ans = prompt("Harness (codex/claude-code/opencode/cursor/gemini, comma-separated, empty=generic): ");
      if (ans.trim()) harnessIds = ans.split(",").map((s) => s.trim()).filter(Boolean);
    }
  }
  // Transport: recompute for the final provider, then ask when ambiguous.
  // The user picks from methods that EXIST (MCP servers / CLI binaries / API tokens).
  let transports = ctx.transports;
  let transportNote = ctx.transportNote;
  let hasTransportFallenBack = ctx.hasTransportFallenBack;
  if (providerId !== ctx.config.provider) {
    transports = detectTransports({
      provider: providerId,
      mcpAvailable: [...ctx.existingMcp, ...mcpServersFromEnv()],
      cliBins: ctx.existingCli,
      custom: ctx.config.customProviders,
    });
    const sel = selectTransport({
      priority: ctx.config.transportPriority ?? ["mcp", "cli", "api"],
      available: transports,
      configured: undefined,
    });
    transport = sel.selected;
    transportNote = sel.reason;
    hasTransportFallenBack = sel.hasFallenBack;
  }
  const explicitTransport = globals.transport ?? flag(rest, "--transport");
  if (isTransportKind(explicitTransport)) {
    transport = explicitTransport;
  } else if (!isNonInteractive && needsTransportChoice(transports, hasTransportFallenBack)) {
    const table = methodTable(providerId, transports, process.env, ctx.config.customProviders);
    out(globals, `\nWhich method should keelson use for ${providerId}?`);
    for (const row of table) {
      const mark = availabilityMark(row.isAvailable, row.method === "api");
      const star = row.method === transport ? " (recommended)" : "";
      const extra = row.isAvailable ? row.evidence : `${row.evidence} (${row.hint})`;
      out(globals, `  ${mark} ${row.method} — ${extra}${star}`);
    }
    if (transportNote) out(globals, `Note: ${transportNote}`);
    const ans = prompt(`Transport for ${providerId} [${transport}] (mcp/cli/api, empty = recommended): `).trim().toLowerCase();
    if (ans === "mcp" || ans === "cli" || ans === "api") transport = ans;
  }
  if (!shouldOutputJson) {
    const table = methodTable(providerId, transports, process.env, ctx.config.customProviders);
    out(globals, "\nTransport:");
    for (const row of table) {
      const mark = availabilityMark(row.method === transport, row.isAvailable);
      const sel = row.method === transport ? " (selected)" : "";
      out(globals, `${mark} ${row.method}${sel} — ${row.isAvailable || row.method === transport ? row.evidence : row.hint || row.evidence}`);
    }
  }
  if (onlyHarness) harnessIds = [onlyHarness];
  if (shouldInstallAllHarnesses) harnessIds = ["codex", "claude-code", "opencode", "cursor", "gemini"];
  if (harnessIds.length === 0) harnessIds = ["generic"];

  // File-level values only: instruction-file and flag overrides stay out of the file.
  const fileConfig = fileLevelConfig(ctx.cwd);
  const config = normalizeConfig({
    ...DEFAULT_CONFIG,
    provider: providerId,
    transport,
    transportPriority: fileConfig.transportPriority,
    repository: { host, defaultBase: fileConfig.repository?.defaultBase ?? "main" },
    branch: fileConfig.branch,
    pullRequest: fileConfig.pullRequest,
    commit: fileConfig.commit,
    model: { default: modelDefault, aliases: fileConfig.model?.aliases ?? {} },
    harnesses: harnessIds,
    // Re-running init must not silently drop providers registered via `configure --add-provider`.
    ...(fileConfig.customProviders ? { customProviders: fileConfig.customProviders } : {}),
  });

  const createdPath = saveProjectConfig(ctx.cwd, config);
  // --no-skills: the skill is installed user-level (`keelson install`); only set up the repo.
  const createdIntegrations = hasFlag(rest, "--no-skills") ? [] : generateIntegrations(ctx.cwd, harnessIds);
  const conventions = setUpConventions(ctx.cwd, { shouldInstallHook: !hasFlag(rest, "--no-hook") });

  if (shouldOutputJson) {
    outJson({ config: createdPath, harnesses: harnessIds, integrations: createdIntegrations, provider: providerId, transport, host, model: modelDefault, ...conventions });
    return;
  }
  out(globals, "\nCreating configuration...\n");
  out(globals, `Created:\n${createdPath.replace(ctx.cwd + "/", "")}`);
  out(globals, "");
  out(globals, "Created:");
  for (const i of createdIntegrations) out(globals, i);
  if (conventions.prTemplate) out(globals, `${conventions.prTemplate}  (PR/MR description template — edit freely)`);
  out(globals, conventions.commitHook.startsWith("!") ? conventions.commitHook : `commit-msg hook: ${conventions.commitHook}`);
  void existsSync; void readFileSync;
}
