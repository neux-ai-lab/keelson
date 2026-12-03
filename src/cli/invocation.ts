// Composing the command an agent should run next.
//
// A decision option is only useful if its command reproduces the current
// invocation exactly, minus the flags the option itself decides. Flags the option
// sets are stripped here so they can never appear twice — `flag()` returns the
// first match, so a duplicate would silently win over the option's own value.
import type { GlobalFlags } from "@/cli/args.ts";
import { shellQuote } from "@/core/shell.ts";

export const BIN = "keelson";

// Dropped because the option decides them: --ticket, --no-ticket, --create-ticket,
// --base, --yes/-y, --dry-run. Everything flag-shaped is dropped unless listed below.

/** Carried over with their value when present in the command's own args. */
const CARRIED_VALUE_FLAGS = ["--type", "--title", "--summary", "--description", "--testing"];
/** Carried over as-is when present. */
const CARRIED_BOOLEAN_FLAGS = ["--draft"];

function quote(value: string): string {
  // Double quotes keep `$`, backticks and `\` live, so those need single quotes.
  if (/[$`\\!]/.test(value)) return shellQuote(value);
  // Any other shell metacharacter is inert inside double quotes.
  return /[\s#"'&;|<>()*?~[\]{}]/.test(value) ? JSON.stringify(value) : value;
}

function globalParts(globals: GlobalFlags): string[] {
  const parts: string[] = [];
  // `cwd` always has a value, so only a deviation from the real cwd was explicit.
  if (globals.cwd !== process.cwd()) parts.push(`--cwd ${quote(globals.cwd)}`);
  if (globals.provider) parts.push(`--provider ${quote(globals.provider)}`);
  if (globals.transport) parts.push(`--transport ${quote(globals.transport)}`);
  if (globals.host) parts.push(`--host ${quote(globals.host)}`);
  if (globals.model) parts.push(`--model ${quote(globals.model)}`);
  if (globals.isJson) parts.push("--json");
  return parts;
}

function carriedParts(rest: string[]): string[] {
  const parts: string[] = [];
  for (const name of CARRIED_BOOLEAN_FLAGS) {
    if (rest.includes(name)) parts.push(name);
  }
  for (const name of CARRIED_VALUE_FLAGS) {
    const index = rest.indexOf(name);
    const value = index === -1 ? undefined : rest[index + 1];
    if (value !== undefined && !value.startsWith("--")) parts.push(`${name} ${quote(value)}`);
  }
  return parts;
}

/** Flags that consume the following argument, so its value is not a positional. */
const VALUE_FLAGS = new Set([
  "--ticket", "--base", "--type", "--body", "--title", "--query", "-q", "--harness",
  "--summary", "--description", "--testing", "--message", "-m", "--scope", "--file",
]);

export function positionalArgs(rest: string[]): string[] {
  const positional: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === undefined) continue;
    if (arg.startsWith("-")) {
      const next = rest[i + 1];
      if (VALUE_FLAGS.has(arg) && next !== undefined && !next.startsWith("-")) i++;
      continue;
    }
    positional.push(arg);
  }
  return positional;
}

/**
 * `keelson pr --json` — the stable prefix an option appends its own flags to.
 * Note it deliberately omits `--base`; see `DecisionContext.baseCommand`.
 */
export function reinvocationPrefix(globals: GlobalFlags, command: string, rest: string[]): string {
  const positional = positionalArgs(rest).map(quote);
  return [BIN, command, ...positional, ...globalParts(globals), ...carriedParts(rest)].join(" ");
}
