// Asking where a convention change should live, and saving it there.
import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { execSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { decideConfigChange } from "@/core/workflow/config-decisions.ts";
import { optionById } from "@/core/workflow/decisions.ts";
import { renderPRBody } from "@/core/workflow/pr-template.ts";
import { upsertInstructionBlock } from "@/cli/config-change.ts";
import { loadInstructionConfig } from "@/core/config/instructions.ts";
import { skillBody } from "@/integrations/skill-body.ts";

describe("config-change decision", () => {
  const base = {
    sets: ['pullRequest.omitSections=["Files"]'],
    instructionFile: "CLAUDE.md",
    reason: "el PR no debe tener la lista de archivos",
  };

  test("offers project, team rule, global and once; recommends the project file", () => {
    const d = decideConfigChange({ ...base, changes: [{ key: "pullRequest.omitSections", from: [], to: ["Files"] }] });
    expect(d.kind).toBe("config-change");
    expect(d.options.map((o) => o.id)).toEqual(["project", "instructions", "global", "once"]);
    expect(optionById(d, "project")?.isRecommended).toBe(true);
    expect(optionById(d, "project")?.command).toBe(`keelson configure --config 'pullRequest.omitSections=["Files"]'`);
    expect(optionById(d, "global")?.command).toContain("--global");
    expect(optionById(d, "once")?.appendFlags).toBe(`--config 'pullRequest.omitSections=["Files"]'`);
    expect(d.question).toContain(base.reason);
    expect(d.hasAppliedChanges).toBe(false);
  });

  test("when an instruction file sets the key, the team rule is recommended and the file option warns", () => {
    const d = decideConfigChange({
      ...base,
      changes: [{ key: "pullRequest.omitSections", from: ["Files"], to: [], overriddenBy: "AGENTS.md" }],
    });
    expect(optionById(d, "instructions")?.isRecommended).toBe(true);
    expect(optionById(d, "project")?.label).toContain("no effect while AGENTS.md sets it");
  });
});

describe("omitSections", () => {
  test("drops the named section even when it has content", () => {
    const body = renderPRBody({
      type: "feat", summary: "x", ticket: null, linkLine: null, base: "main", commits: ["feat: x"], files: ["a.ts"],
    }, undefined, ["files"]);
    expect(body).not.toContain("## Files");
    expect(body).toContain("## Changes");
  });
});

describe("instruction block upsert", () => {
  test("appends a block, then merges into it without touching the rest", () => {
    const dir = mkdtempSync(join(tmpdir(), "tf-upsert-"));
    const path = join(dir, "CLAUDE.md");
    writeFileSync(path, "# Team\n\nBe nice.\n");
    upsertInstructionBlock(path, { commit: { allowBody: true } });
    upsertInstructionBlock(path, { commit: { maxSubjectLength: 60 } });
    const text = readFileSync(path, "utf8");
    expect(text.startsWith("# Team\n\nBe nice.\n")).toBe(true);
    expect(text.match(/```keelson/g)?.length).toBe(1);
    expect(loadInstructionConfig(dir).layer.commit).toEqual({ allowBody: true, maxSubjectLength: 60 });
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("generated skill", () => {
  test("tells the agent to ask before changing a convention", () => {
    const body = skillBody("Claude Code");
    expect(body).toContain("configure --propose");
    expect(body).toContain("pullRequest.omitSections");
  });
});

describe("end to end", () => {
  const cli = resolve("src/cli/index.ts");
  let dir = "";
  let home = "";
  const run = (args: string[]) =>
    spawnSync("bun", [cli, "--cwd", dir, "--json", ...args], { cwd: dir, encoding: "utf8", env: { ...process.env, HOME: home } });

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "tf-change-"));
    home = mkdtempSync(join(tmpdir(), "tf-home-"));
    execSync("git init -q -b main", { cwd: dir });
  });
  afterAll(() => { rmSync(dir, { recursive: true, force: true }); rmSync(home, { recursive: true, force: true }); });

  test("--propose asks (exit 3) and saves nothing", () => {
    const r = run(["configure", "--propose", "--config", "commit.allowBody=true"]);
    expect(r.status).toBe(3);
    expect(r.stdout).toContain('"kind": "config-change"');
    expect(spawnSync("ls", [join(dir, ".keelson")]).status).not.toBe(0);
  }, 20_000);

  test("--global writes the user's global config", () => {
    expect(run(["configure", "--global", "--config", "commit.maxSubjectLength=50"]).status).toBe(0);
    expect(readFileSync(join(home, ".keelson/config.json"), "utf8")).toContain('"maxSubjectLength": 50');
  }, 20_000);

  test("an invalid key is a usage error", () => {
    expect(run(["configure", "--propose", "--config", "commit.nope=1"]).status).toBe(2);
  }, 20_000);
});
