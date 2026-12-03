// User-level install (`keelson install`), `init --no-skills`, and install.sh end to end.
import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { execSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { installUserSkills, uninstallUserSkills, userInstallStatus } from "@/integrations/user-install.ts";
import { skillBody } from "@/integrations/skill-body.ts";

const tmp = (prefix: string): string => mkdtempSync(join(tmpdir(), prefix));

describe("user-level skills", () => {
  test("installs for Claude Code (~/.claude/skills) and Codex/OpenCode/Gemini (~/.agents/skills)", () => {
    const home = tmp("tf-home-");
    expect(userInstallStatus(home).every((t) => !t.isInstalled)).toBe(true);
    const status = installUserSkills(home);
    expect(status.map((t) => t.display)).toEqual(["~/.claude/skills/keelson/SKILL.md", "~/.agents/skills/keelson/SKILL.md"]);
    expect(status.every((t) => t.isInstalled && !t.isOutdated)).toBe(true);
    expect(readFileSync(join(home, ".claude/skills/keelson/SKILL.md"), "utf8")).toBe(skillBody("Claude Code"));
    rmSync(home, { recursive: true, force: true });
  });

  test("an older copy is reported outdated; uninstall removes only Keelson's folders", () => {
    const home = tmp("tf-home-");
    installUserSkills(home);
    writeFileSync(join(home, ".agents/skills/keelson/SKILL.md"), "old");
    mkdirSync(join(home, ".claude/skills/other"), { recursive: true });
    expect(userInstallStatus(home)[1]?.isOutdated).toBe(true);
    expect(uninstallUserSkills(home)).toEqual(["~/.claude/skills/keelson", "~/.agents/skills/keelson"]);
    expect(existsSync(join(home, ".claude/skills/keelson"))).toBe(false);
    expect(existsSync(join(home, ".claude/skills/other"))).toBe(true);
    rmSync(home, { recursive: true, force: true });
  });

  test("the skill tells the agent to set up a new repo without re-adding the skill", () => {
    expect(skillBody("Claude Code")).toContain("keelson init --yes --no-skills");
  });
});

describe("init --no-skills", () => {
  test("writes config, template and hook, but no per-repo skill", () => {
    const dir = tmp("tf-noskill-");
    execSync("git init -q -b main", { cwd: dir });
    const r = spawnSync("bun", [resolve("src/cli/index.ts"), "--cwd", dir, "init", "--yes", "--no-skills", "--json"], { cwd: dir, encoding: "utf8" });
    expect(r.status).toBe(0);
    expect(existsSync(join(dir, ".keelson/config.json"))).toBe(true);
    expect(existsSync(join(dir, ".keelson/pr-template.md"))).toBe(true);
    expect(existsSync(join(dir, ".git/hooks/commit-msg"))).toBe(true);
    expect(existsSync(join(dir, ".claude/skills/keelson"))).toBe(false);
    rmSync(dir, { recursive: true, force: true });
  }, 30_000);
});

describe("install.sh (end to end)", () => {
  // The "binary" is a stub that forwards to the CLI from source: what is under test
  // is install.sh (download, install dir, PATH hint) and `keelson install`, not
  // `bun build --compile`. Release binaries are smoke-tested in the release workflow.
  let work = "";
  beforeAll(() => {
    work = tmp("tf-installsh-");
    writeFileSync(join(work, "keelson-built"), `#!/bin/sh\nexec bun ${resolve("src/cli/index.ts")} "$@"\n`);
  });
  afterAll(() => rmSync(work, { recursive: true, force: true }));

  test("downloads the binary, installs it and the agent skills", () => {
    const home = join(work, "home");
    const bin = join(work, "bin");
    mkdirSync(home);
    const r = spawnSync("sh", [resolve("install.sh")], {
      encoding: "utf8",
      env: {
        PATH: process.env["PATH"] ?? "",
        HOME: home,
        KEELSON_INSTALL_DIR: bin,
        KEELSON_BINARY_URL: `file://${join(work, "keelson-built")}`,
      },
    });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain(`Installed ${bin}/keelson`);
    expect(r.stdout).toContain("Add Keelson to your PATH");
    expect(existsSync(join(home, ".claude/skills/keelson/SKILL.md"))).toBe(true);
    expect(existsSync(join(home, ".agents/skills/keelson/SKILL.md"))).toBe(true);
    expect(spawnSync(join(bin, "keelson"), ["--help"], { encoding: "utf8" }).stdout).toContain("keelson");
  }, 60_000);

  test("KEELSON_NO_SKILL=1 installs only the binary", () => {
    const home = join(work, "home2");
    mkdirSync(home);
    const r = spawnSync("sh", [resolve("install.sh")], {
      encoding: "utf8",
      env: {
        PATH: process.env["PATH"] ?? "", HOME: home, KEELSON_NO_SKILL: "1",
        KEELSON_INSTALL_DIR: join(work, "bin2"), KEELSON_BINARY_URL: `file://${join(work, "keelson-built")}`,
      },
    });
    expect(r.status).toBe(0);
    expect(existsSync(join(home, ".claude/skills/keelson"))).toBe(false);
  }, 60_000);
});
