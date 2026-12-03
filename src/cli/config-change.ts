// `configure --propose | --global | --instruction <file>` with `--config key=value`.
//
//   --propose        ask where the change should live (decision, exit 3), save nothing
//   --global         write it to ~/.keelson/config.json
//   --instruction F  write it as a team rule: the ```keelson block in F (CLAUDE.md, …)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { GlobalFlags } from "@/cli/args.ts";
import { flag, hasFlag, out, outJson } from "@/cli/args.ts";
import { configLayers } from "@/cli/context.ts";
import { EXIT_ASK, EXIT_USAGE } from "@/cli/exit-codes.ts";
import { leafKeys, loadInstructionConfig } from "@/core/config/instructions.ts";
import type { ConfigLayer } from "@/core/config/precedence.ts";
import { mergeLayer, parseConfigSets, resolveConfig } from "@/core/config/precedence.ts";
import { configLayerSchema, normalizeConfig } from "@/core/config/schema.ts";
import { loadGlobalConfig, saveGlobalConfig } from "@/core/config/store.ts";
import { decideConfigChange } from "@/core/workflow/config-decisions.ts";
import { renderDecision } from "@/core/workflow/decisions.ts";

const BLOCK = /^```keelson[^\n]*\n([\s\S]*?)^```[^\n]*$/m;

export function isConfigChangeMode(rest: string[]): boolean {
  return hasFlag(rest, "--propose", "--global") || flag(rest, "--instruction") !== undefined;
}

function valueAt(source: unknown, key: string): unknown {
  return key.split(".").reduce<unknown>(
    (node, part) => (typeof node === "object" && node !== null ? (node as Record<string, unknown>)[part] : undefined),
    source,
  );
}

function fail(globals: GlobalFlags, errors: string[]): void {
  process.exitCode = EXIT_USAGE;
  if (globals.isJson) outJson({ status: "error", errors });
  else out(globals, `Invalid --config:\n- ${errors.join("\n- ")}`);
}

/** Where a team rule should go: the file already overriding a key, else the harness's own file. */
function instructionTarget(cwd: string, overriding: string[]): string {
  if (overriding[0]) return overriding[0];
  if (existsSync(join(cwd, "CLAUDE.md"))) return "CLAUDE.md";
  if (existsSync(join(cwd, "AGENTS.md"))) return "AGENTS.md";
  return "CLAUDE.md";
}

function propose(globals: GlobalFlags, rest: string[], sets: ConfigLayer): void {
  const layers = configLayers(globals);
  // "from" is the value in effect WITHOUT the proposed sets.
  const current = resolveConfig({ ...layers, explicit: { ...layers.explicit, sets: undefined } });
  const { keySources } = loadInstructionConfig(globals.cwd);
  const changes = leafKeys(sets).map((key) => ({
    key, from: valueAt(current, key), to: valueAt(sets, key), overriddenBy: keySources[key],
  }));
  const overriding = changes.flatMap((c) => (c.overriddenBy ? [c.overriddenBy] : []));
  const decision = decideConfigChange({
    sets: globals.configSets, changes, reason: flag(rest, "--reason"),
    instructionFile: instructionTarget(globals.cwd, overriding),
  });
  process.exitCode = EXIT_ASK;
  if (globals.isJson) outJson({ status: "ask", decision, hasAppliedChanges: false });
  else out(globals, renderDecision(decision));
}

function saveGlobal(globals: GlobalFlags, sets: ConfigLayer): void {
  const next = normalizeConfig(mergeLayer(loadGlobalConfig() ?? {}, sets));
  const path = saveGlobalConfig(next);
  if (globals.isJson) outJson({ status: "updated", path, changed: globals.configSets });
  else out(globals, [`Updated ${path}`, ...globals.configSets.map((s) => `  ${s}`)].join("\n"));
}

/** Merges the sets into the file's first ```keelson block, or appends one. */
export function upsertInstructionBlock(path: string, sets: ConfigLayer): { errors: string[] } {
  const text = existsSync(path) ? readFileSync(path, "utf8") : "";
  const match = text.match(BLOCK);
  let existing: ConfigLayer = {};
  if (match) {
    const parsed = configLayerSchema.safeParse(JSON.parse(match[1] ?? "{}") as unknown);
    if (!parsed.success) return { errors: [`the existing keelson block in ${path} is invalid; fix it first`] };
    existing = parsed.data;
  }
  const merged = mergeLayer(existing, sets);
  const block = "```keelson\n" + JSON.stringify(merged, null, 2) + "\n```";
  const next = match
    ? text.replace(BLOCK, block)
    : `${text}${text && !text.endsWith("\n") ? "\n" : ""}${text ? "\n" : ""}## keelson conventions\n\n${block}\n`;
  writeFileSync(path, next);
  return { errors: [] };
}

function saveInstruction(globals: GlobalFlags, file: string, sets: ConfigLayer): void {
  const { errors } = upsertInstructionBlock(join(globals.cwd, file), sets);
  if (errors.length > 0) { fail(globals, errors); return; }
  if (globals.isJson) outJson({ status: "updated", path: file, changed: globals.configSets });
  else out(globals, [`Updated ${file} (team rule — wins over .keelson/config.json)`, ...globals.configSets.map((s) => `  ${s}`)].join("\n"));
}

export function cmdConfigChange(globals: GlobalFlags, rest: string[]): void {
  const parsed = parseConfigSets(globals.configSets);
  if (globals.configSets.length === 0) parsed.errors.push('pass the change as --config key=value (e.g. --config pullRequest.omitSections=["Files"])');
  if (parsed.errors.length > 0) { fail(globals, parsed.errors); return; }
  const file = flag(rest, "--instruction");
  if (hasFlag(rest, "--propose")) propose(globals, rest, parsed.layer);
  else if (file) saveInstruction(globals, file, parsed.layer);
  else saveGlobal(globals, parsed.layer);
}
