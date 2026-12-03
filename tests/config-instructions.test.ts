// Instruction files (AGENTS.md, CLAUDE.md, skills, commands) outrank the config file;
// `--config` flags outrank everything.
import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { execSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { loadInstructionConfig } from "@/core/config/instructions.ts";
import { parseConfigSets, resolveConfig } from "@/core/config/precedence.ts";
import { parseProjectConfig } from "@/core/config/schema.ts";

const block = (json: object): string => `# Notes\n\n\`\`\`keelson\n${JSON.stringify(json)}\n\`\`\`\n`;

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "tf-instr-"));
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  return dir;
}

describe("instruction blocks", () => {
  test("commands > skills > CLAUDE.md > AGENTS.md", () => {
    const dir = repo({
      "AGENTS.md": block({ commit: { maxSubjectLength: 50, allowBody: true } }),
      "CLAUDE.md": block({ commit: { maxSubjectLength: 60 } }),
      ".claude/skills/git-style/SKILL.md": block({ commit: { maxSubjectLength: 70, types: ["feat", "fix"] } }),
      ".claude/commands/ship.md": block({ commit: { maxSubjectLength: 90 } }),
    });
    const scan = loadInstructionConfig(dir);
    expect(scan.layer.commit).toEqual({ maxSubjectLength: 90, allowBody: true, types: ["feat", "fix"] });
    expect(scan.sources).toEqual(["AGENTS.md", "CLAUDE.md", ".claude/skills/git-style/SKILL.md", ".claude/commands/ship.md"]);
    rmSync(dir, { recursive: true, force: true });
  });

  test("files without a block, keelson's own skill and invalid blocks do not configure", () => {
    const dir = repo({
      "CLAUDE.md": "Commits may have a body.\n",
      ".claude/skills/keelson/SKILL.md": block({ commit: { allowBody: true } }),
      "AGENTS.md": block({ commit: { alowBody: true } }),
    });
    const scan = loadInstructionConfig(dir);
    expect(scan.layer).toEqual({});
    expect(scan.sources).toEqual([]);
    expect(scan.warnings.join()).toContain("AGENTS.md");
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("precedence", () => {
  test("instruction files beat the config file; flags beat instructions", () => {
    const project = { version: 1 as const, commit: { allowBody: false, maxSubjectLength: 72 } };
    const instructions = { commit: { allowBody: true } };
    expect(resolveConfig({ global: null, project, instructions, env: {} }).commit?.allowBody).toBe(true);
    const sets = parseConfigSets(["commit.allowBody=false"]).layer;
    expect(resolveConfig({ global: null, project, instructions, env: {}, explicit: { sets } }).commit?.allowBody).toBe(false);
  });

  test("--config parses nested keys and JSON values, and rejects unknown keys", () => {
    const ok = parseConfigSets(["commit.types=[\"feat\",\"fix\"]", "pullRequest.titleFormat={ticket}: {summary}", "commit.maxSubjectLength=50"]);
    expect(ok.errors).toEqual([]);
    expect(ok.layer).toEqual({ commit: { types: ["feat", "fix"], maxSubjectLength: 50 }, pullRequest: { titleFormat: "{ticket}: {summary}" } });
    expect(parseConfigSets(["commit.nope=1"]).errors.length).toBeGreaterThan(0);
    expect(parseConfigSets(["broken"]).errors.length).toBe(1);
  });
});

describe("end to end: hook, commit and configure honour the same layers", () => {
  const cli = resolve("src/cli/index.ts");
  let dir = "";
  const run = (args: string[]) => spawnSync("bun", [cli, "--cwd", dir, ...args], { cwd: dir, encoding: "utf8" });
  const git = (cmd: string): string => execSync(`git ${cmd}`, { cwd: dir, encoding: "utf8", stdio: "pipe" });
  const gitCommit = (...messages: string[]) =>
    spawnSync("git", ["commit", "-q", ...messages.flatMap((m) => ["-m", m])], { cwd: dir, encoding: "utf8" });
  let n = 0;
  const stage = (): void => { writeFileSync(join(dir, `f${n++}.txt`), "x"); git("add -A"); };

  beforeAll(() => {
    dir = repo({});
    git("init -q -b main");
    git("config user.email t@t.t");
    git("config user.name t");
    git("commit -q --allow-empty -m 'chore: root'");
    expect(run(["commit", "hook", "--yes"]).status).toBe(0);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  test("by default the hook rejects a body", () => {
    stage();
    expect(gitCommit("feat: x", "why").status).not.toBe(0);
  }, 20_000);

  test("a CLAUDE.md block allowing a body wins over the config file", () => {
    writeFileSync(join(dir, "CLAUDE.md"), block({ commit: { allowBody: true } }));
    expect(gitCommit("feat: x", "why").status).toBe(0);
    rmSync(join(dir, "CLAUDE.md"));
  }, 20_000);

  test("commit --config reaches the hook", () => {
    stage();
    const r = run(["--config", "commit.allowBody=true", "commit", "-m", "feat: y\n\nbecause", "--yes"]);
    expect(r.status).toBe(0);
    expect(git("log -1 --format=%B").trim()).toBe("feat: y\n\nbecause");
  }, 20_000);

  test("configure --config and --fill-defaults write everything to the file", () => {
    expect(run(["configure", "--config", "commit.maxSubjectLength=60"]).status).toBe(0);
    const saved = parseProjectConfig(JSON.parse(readFileSync(join(dir, ".keelson/config.json"), "utf8")) as unknown).config;
    expect(saved?.commit?.maxSubjectLength).toBe(60);
    expect(saved?.commit?.allowTrailers).toBe(false);
    expect(saved?.pullRequest?.titleFormat).toBe("{type}({scope}): {summary}");
    expect(saved?.pullRequest?.template).toBe(".keelson/pr-template.md");
  }, 20_000);

  test("an instruction-file override is applied but never written into the file", () => {
    writeFileSync(join(dir, "AGENTS.md"), block({ commit: { maxSubjectLength: 40 } }));
    expect(run(["configure", "--config", "commit.allowBody=false"]).status).toBe(0);
    const saved = parseProjectConfig(JSON.parse(readFileSync(join(dir, ".keelson/config.json"), "utf8")) as unknown).config;
    expect(saved?.commit?.maxSubjectLength).toBe(60);
    expect(run(["commit", "lint", "-m", `feat: ${"a".repeat(40)}`]).status).toBe(1);
    rmSync(join(dir, "AGENTS.md"));
  }, 20_000);
});
