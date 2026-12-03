// Fixture harness for the end-to-end PR flow: a real git repo in a temp dir plus a
// fake `gh` on a scoped PATH, so the real adapter, its Zod parsing and the shell
// timeout are all exercised instead of stubbed.
import { beforeEach, afterEach } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { main } from "@/cli/index.ts";

interface Fixture {
  dir: string;
  logPath: string;
}

export let fixture: Fixture;
let originalPath: string | undefined;
let originalHome: string | undefined;
let originalLog: string | undefined;
let writes: string[];
let originalWrite: typeof process.stdout.write;

/** A `gh` that answers from canned JSON and records every argv it was given. */
function installFakeGh(dir: string, responses: Record<string, string>): void {
  const bin = join(dir, "bin");
  mkdirSync(bin, { recursive: true });
  const cases = Object.entries(responses)
    .map(([key, value]) => `  ${JSON.stringify(key)}) cat <<'JSON'\n${value}\nJSON\n  ;;`)
    .join("\n");
  writeFileSync(
    join(bin, "gh"),
    `#!/bin/sh\nprintf '%s\\n' "$*" >> "$GH_LOG"\ncase "$1 $2" in\n${cases}\n  *) echo '{}' ;;\nesac\n`,
  );
  chmodSync(join(bin, "gh"), 0o755);
}

function git(dir: string, cmd: string): void {
  execSync(`git ${cmd}`, { cwd: dir, stdio: "ignore" });
}

/** A temp dir that is deliberately NOT a git repo. */
export function makeBareDir(): void {
  const dir = mkdtempSync(join(tmpdir(), "tf-nogit-"));
  fixture = { dir, logPath: join(dir, "gh-calls.log") };
  process.env["KEELSON_HOME"] = join(dir, "home");
  mkdirSync(join(dir, "home"), { recursive: true });
  process.env["GH_LOG"] = fixture.logPath;
  installFakeGh(dir, { "issue list": "[]", "pr list": "[]" });
  process.env["PATH"] = `${join(dir, "bin")}:/usr/bin:/bin`;
}

function makeRepo(opts: { branch: string; commit: string }): Fixture {
  const dir = mkdtempSync(join(tmpdir(), "tf-prflow-"));
  git(dir, "init -q -b main .");
  git(dir, "config user.email t@example.com");
  git(dir, "config user.name Tester");
  writeFileSync(join(dir, "README.md"), "# fixture\n");
  git(dir, "add -A");
  git(dir, 'commit -qm "initial"');
  git(dir, `checkout -q -b ${opts.branch}`);
  mkdirSync(join(dir, "src"), { recursive: true });
  writeFileSync(join(dir, "src/otp.ts"), "export const otp = 1;\n");
  git(dir, "add -A");
  git(dir, `commit -qm ${JSON.stringify(opts.commit)}`);
  return { dir, logPath: join(dir, "gh-calls.log") };
}

/** Runs the CLI in-process and returns stdout plus the exit code it set. */
export async function run(args: string[]): Promise<{ stdout: string; exitCode: number }> {
  writes = [];
  process.exitCode = 0;
  await main(["--cwd", fixture.dir, "--provider", "github-issues", "--transport", "cli", ...args]);
  return { stdout: writes.join(""), exitCode: process.exitCode ?? 0 };
}

export async function runJson(args: string[]): Promise<{ json: Record<string, unknown>; exitCode: number }> {
  const result = await run(["--json", ...args]);
  return { json: JSON.parse(result.stdout) as Record<string, unknown>, exitCode: result.exitCode };
}

export function ghCalls(): string {
  return existsSync(fixture.logPath) ? readFileSync(fixture.logPath, "utf8") : "";
}

export function decisionOf(json: Record<string, unknown>): { kind: string; options: { id: string; command: string }[] } {
  return json["decision"] as { kind: string; options: { id: string; command: string }[] };
}

/** Replays an option's command through the in-process CLI. */
export function argsFromCommand(command: string): string[] {
  const withoutBin = command.replace(/^keelson /, "");
  const tokens = withoutBin.match(/"[^"]*"|\S+/g) ?? [];
  const args = tokens.map((t) => (t.startsWith('"') ? t.slice(1, -1) : t));
  // --cwd/--provider/--transport are re-added by `run`.
  const dropped = new Set(["--cwd", "--provider", "--transport", "--json"]);
  const kept: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === undefined) continue;
    if (dropped.has(arg)) {
      if (arg !== "--json") i++;
      continue;
    }
    kept.push(arg);
  }
  return kept.slice(1); // drop the command name; `run` passes it back explicitly
}

beforeEach(() => {
  originalPath = process.env["PATH"];
  originalHome = process.env["KEELSON_HOME"];
  originalLog = process.env["GH_LOG"];
  originalWrite = process.stdout.write.bind(process.stdout);
  writes = [];
  process.stdout.write = (chunk: string | Uint8Array): boolean => {
    writes.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
    return true;
  };
});

afterEach(() => {
  process.stdout.write = originalWrite;
  if (originalPath === undefined) delete process.env["PATH"];
  else process.env["PATH"] = originalPath;
  if (originalHome === undefined) delete process.env["KEELSON_HOME"];
  else process.env["KEELSON_HOME"] = originalHome;
  if (originalLog === undefined) delete process.env["GH_LOG"];
  else process.env["GH_LOG"] = originalLog;
  process.exitCode = 0;
  rmSync(fixture.dir, { recursive: true, force: true });
});

export function arrange(opts: {
  branch?: string;
  commit?: string;
  responses: Record<string, string>;
  isGhBroken?: boolean;
}): void {
  fixture = makeRepo({ branch: opts.branch ?? "feat/password-reset", commit: opts.commit ?? "add OTP retry to the mailer" });
  // An isolated home: the developer's own MCP configs must not pick the transport.
  process.env["KEELSON_HOME"] = join(fixture.dir, "home");
  mkdirSync(join(fixture.dir, "home"), { recursive: true });
  process.env["GH_LOG"] = fixture.logPath;
  if (opts.isGhBroken) {
    // A `gh` that fails on every call: the deterministic stand-in for an absent,
    // unauthenticated or erroring provider. Removing it from PATH entirely would
    // also remove `git`, which measures something else.
    const bin = join(fixture.dir, "bin");
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "gh"), '#!/bin/sh\nprintf "%s\\n" "$*" >> "$GH_LOG"\nexit 1\n');
    chmodSync(join(bin, "gh"), 0o755);
    process.env["PATH"] = `${bin}:/usr/bin:/bin`;
    return;
  }
  installFakeGh(fixture.dir, opts.responses);
  process.env["PATH"] = `${join(fixture.dir, "bin")}:/usr/bin:/bin`;
}

