// Commit and PR/MR conventions: formats, linting, templates, the commit command and hook.
import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { execSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { inferType, normalizeSummary, renderFormat } from "@/core/workflow/message-format.ts";
import { lintCommitMessage } from "@/core/workflow/commit-message.ts";
import { lintPR, renderPRBody } from "@/core/workflow/pr-template.ts";
import { composePR } from "@/cli/pr-compose.ts";
import { normalizeConfig } from "@/core/config/schema.ts";

const TYPES = ["feat", "fix", "chore"];

describe("message format", () => {
  test("scope defaults to the ticket and collapses when absent", () => {
    expect(renderFormat("{type}({scope}): {summary}", { type: "feat", ticket: "AUTH-1", summary: "add x" })).toBe("feat(AUTH-1): add x");
    expect(renderFormat("{type}({scope}): {summary}", { type: "feat", summary: "add x" })).toBe("feat: add x");
  });
  test("summary: lowercase first letter, keep acronyms, drop the period", () => {
    expect(normalizeSummary("Add login.")).toBe("add login");
    expect(normalizeSummary("API keys rotate")).toBe("API keys rotate");
  });
  test("type comes from the branch, then commits, then feat", () => {
    expect(inferType({ branch: "fix/AUTH-1-x", commits: [], types: TYPES })).toBe("fix");
    expect(inferType({ branch: "feature/x", commits: [], types: TYPES })).toBe("feat");
    expect(inferType({ branch: "AUTH-1-x", commits: ["chore: bump"], types: TYPES })).toBe("chore");
    expect(inferType({ branch: "x", commits: ["random"], types: TYPES })).toBe("feat");
  });
});

describe("commit lint (defaults)", () => {
  const isValid = (msg: string): boolean => lintCommitMessage(msg).isValid;
  test("a single conventional subject passes", () => {
    expect(isValid("feat(AUTH-1): add password reset")).toBe(true);
    expect(isValid("fix: handle expired tokens\n")).toBe(true);
    expect(isValid("fix: handle tokens\n# Please enter the commit message\n")).toBe(true);
  });
  test("AI attribution, session links and trailers are rejected", () => {
    expect(isValid("feat: x\n\nCo-Authored-By: Claude <noreply@anthropic.com>")).toBe(false);
    expect(isValid("feat: x\n\nClaude-Session: https://claude.ai/code/session_1")).toBe(false);
    expect(isValid("feat: x\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)")).toBe(false);
    expect(isValid("feat: x\n\nSigned-off-by: someone")).toBe(false);
  });
  test("body, bad type, long subject and trailing period are rejected", () => {
    expect(isValid("feat: x\n\nlonger explanation")).toBe(false);
    expect(isValid("feature: x")).toBe(false);
    expect(isValid(`feat: ${"a".repeat(80)}`)).toBe(false);
    expect(isValid("feat: add x.")).toBe(false);
    expect(isValid("add x")).toBe(false);
  });
  test("config can allow a body but AI attribution stays forbidden", () => {
    const config = { allowBody: true };
    expect(lintCommitMessage("feat: x\n\nwhy it matters", config).isValid).toBe(true);
    expect(lintCommitMessage("feat: x\n\nwhy\n\nGenerated with Claude Code", config).isValid).toBe(false);
  });
  test("requireTicket checks the subject mentions the branch ticket", () => {
    expect(lintCommitMessage("feat: x", { requireTicket: true }, { ticketId: "AUTH-1" }).isValid).toBe(false);
    expect(lintCommitMessage("feat(AUTH-1): x", { requireTicket: true }, { ticketId: "AUTH-1" }).isValid).toBe(true);
  });
});

describe("PR template", () => {
  const content = {
    type: "feat", summary: "add reset", ticket: null, linkLine: "Closes #42", base: "main",
    commits: ["abc1234 feat: add reset"], files: ["src/a.ts"],
  };
  test("renders sections, strips SHAs and drops empty ones", () => {
    const body = renderPRBody(content);
    expect(body).toContain("## Summary\nadd reset");
    expect(body).toContain("- feat: add reset");
    expect(body).toContain("Closes #42");
    expect(body).not.toContain("## How to test");
  });
  test("testing text fills its section", () => {
    expect(renderPRBody({ ...content, testing: "bun test" })).toContain("## How to test\nbun test");
  });
  test("AI footers in a PR are rejected", () => {
    expect(lintPR("feat: x", "body\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)").isValid).toBe(false);
    expect(lintPR("feat: x", "body").isValid).toBe(true);
  });
  test("a project template file wins over the built-in one", () => {
    const dir = mkdtempSync(join(tmpdir(), "tf-tpl-"));
    mkdirSync(join(dir, ".keelson"));
    writeFileSync(join(dir, ".keelson/pr-template.md"), "### What\n{summary}\n\n### Ticket\n{ticket_link}\n");
    const pr = composePR({
      cwd: dir, config: normalizeConfig({}), branch: "fix/AUTH-9-x",
      ticket: { id: "AUTH-9", title: "Tokens expire early", provider: "linear" }, linkLine: "Closes AUTH-9",
      base: "main", commits: [], files: [], text: {},
    });
    expect(pr.title).toBe("fix(AUTH-9): tokens expire early");
    expect(pr.body).toBe("### What\ntokens expire early\n\n### Ticket\nCloses AUTH-9\n");
    expect(pr.templateSource).toBe(".keelson/pr-template.md");
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("commit command + commit-msg hook (real git repo)", () => {
  const cli = resolve("src/cli/index.ts");
  let dir = "";
  const run = (args: string[]) => spawnSync("bun", [cli, "--cwd", dir, ...args], { cwd: dir, encoding: "utf8" });
  const git = (cmd: string): string => execSync(`git ${cmd}`, { cwd: dir, encoding: "utf8", stdio: "pipe" });

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "tf-commit-"));
    git("init -q -b main");
    git("config user.email t@t.t");
    git("config user.name t");
    git("commit -q --allow-empty -m 'chore: root'");
    git("checkout -q -b fix/AUTH-7-tokens");
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  test("composes the subject with the branch ticket and commits only that line", () => {
    writeFileSync(join(dir, "a.txt"), "a");
    git("add a.txt");
    const r = run(["commit", "--summary", "Handle expired tokens.", "--yes"]);
    expect(r.status).toBe(0);
    expect(git("log -1 --format=%B").trim()).toBe("fix(AUTH-7): handle expired tokens");
  });

  test("rejects a message with a co-author trailer before committing", () => {
    const r = run(["commit", "-m", "fix: x\n\nCo-Authored-By: Claude <noreply@anthropic.com>", "--yes"]);
    expect(r.status).toBe(2);
  });

  test("the installed hook blocks plain git commits that break the rules", () => {
    expect(run(["commit", "hook", "--yes"]).status).toBe(0);
    writeFileSync(join(dir, "b.txt"), "b");
    git("add b.txt");
    const bad = spawnSync("git", ["commit", "-q", "-m", "fix: y", "-m", "Claude-Session: https://claude.ai/code/x"], { cwd: dir, encoding: "utf8" });
    expect(bad.status).not.toBe(0);
    const good = spawnSync("git", ["commit", "-q", "-m", "fix(AUTH-7): y"], { cwd: dir, encoding: "utf8" });
    expect(good.status).toBe(0);
  }, 20_000);
});
