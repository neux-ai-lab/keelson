// Single choke point for every shell-out, so timeout, stderr and environment
// handling are uniform.
import { execSync } from "node:child_process";

const CLI_TIMEOUT_MS = 15_000;

export interface ShellOptions {
  cwd?: string;
  /** Appends `2>/dev/null` unless the command already redirects stderr. */
  shouldSilenceStderr?: boolean;
  timeoutMs?: number;
}

export function sh(cmd: string, opts: ShellOptions = {}): string {
  const command = opts.shouldSilenceStderr && !cmd.includes("2>") ? `${cmd} 2>/dev/null` : cmd;
  return execSync(command, {
    encoding: "utf8",
    timeout: opts.timeoutMs ?? CLI_TIMEOUT_MS,
    cwd: opts.cwd,
    // Passed explicitly: without it Bun resolves binaries against the PATH captured
    // at startup, so a PATH changed at runtime is silently ignored and the real
    // binary runs instead of the intended one.
    env: process.env,
  });
}

/**
 * Quotes one argument for `sh`. Single quotes, because inside double quotes the
 * shell still expands `$VAR`, `$(...)` and backticks — and titles, bodies and
 * commit subjects routinely contain them.
 */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}
