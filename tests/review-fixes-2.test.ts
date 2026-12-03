// Regressions for the second full-code review (2026-11-30): config layering,
// provider-rejected branch ids, and stack push/create for branches without a PR.
import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mergeConfigLayers, resolveConfig } from "@/core/config/precedence.ts";
import { resolveTicketRef } from "@/cli/ticket-lookup.ts";
import type { Ctx } from "@/cli/context.ts";
import { buildStack, withLocalBranches } from "@/core/graph/stacks.ts";
import { planStackPush } from "@/core/workflow/stacks.ts";
import { createStackBranches, localStackBranches } from "@/cli/stack-local.ts";
import type { ChangeRequest } from "@/core/models.ts";

describe("config layering", () => {
  test("global values survive a project config that does not set them", () => {
    const c = resolveConfig({
      global: { version: 1, provider: "linear", repository: { defaultBase: "develop" } },
      project: { version: 1, branch: { format: "{ticket}-{slug}" } },
      env: {},
    });
    expect(c.provider).toBe("linear");
    expect(c.repository?.defaultBase).toBe("develop");
    expect(c.branch?.format).toBe("{ticket}-{slug}");
  });
  test("nested fields merge instead of replacing the whole object", () => {
    const c = resolveConfig({
      global: { version: 1, repository: { defaultBase: "develop" } },
      project: { version: 1, repository: { host: "gitlab" } },
      env: {},
    });
    expect(c.repository).toEqual({ defaultBase: "develop", host: "gitlab" });
  });
  test("unconfigured fields stay unset so detection can fill them", () => {
    const raw = mergeConfigLayers({ global: null, project: { version: 1 }, env: {} });
    expect(raw.provider).toBeUndefined();
    expect(raw.transport).toBeUndefined();
    expect(raw.repository?.host).toBeUndefined();
  });
});

describe("branch-derived ticket ids", () => {
  const ctx = { branch: "fix/UTF-8-decoding", config: { provider: "linear" } } as unknown as Ctx;
  test("a key the provider confirmed missing is not attached", () => {
    expect(resolveTicketRef({ kind: "none" }, ctx, { rejectedBranchTicket: "UTF-8" })).toBeNull();
  });
  test("an unverified key is still attached (provider could not say)", () => {
    expect(resolveTicketRef({ kind: "none" }, ctx)?.id).toBe("UTF-8");
  });
});

const cr = (id: string, head: string, base: string): ChangeRequest => ({
  id, number: Number(id.slice(1)), title: head, head, base, state: "open", ticketIds: [], host: "github",
});

describe("stack push plans PRs for local branches without one", () => {
  test("withLocalBranches appends missing items and push plans their creation", () => {
    const stack = buildStack({ id: "AUTH-1", crs: [cr("#1", "feat/AUTH-1-base", "main")], base: "main" });
    const extended = withLocalBranches(stack, [{ branch: "feat/AUTH-1-api", parent: "feat/AUTH-1-base" }]);
    const plan = planStackPush(extended, [], [cr("#1", "feat/AUTH-1-base", "main")]);
    expect(plan.toCreate).toEqual([{ head: "feat/AUTH-1-api", base: "feat/AUTH-1-base" }]);
    expect(plan.skipped).toEqual(["feat/AUTH-1-base"]);
  });
});

describe("stack branches against a real git repo", () => {
  let dir = "";
  const git = (cmd: string): string => execSync(`git ${cmd}`, { cwd: dir, encoding: "utf8", stdio: "pipe" });
  const commit = (msg: string): void => { git(`commit --allow-empty -q -m "${msg}"`); };

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "tf-stack-"));
    git("init -q -b main");
    git("config user.email t@t.t");
    git("config user.name t");
    commit("root");
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  test("createStackBranches creates each branch from its parent", () => {
    const out = createStackBranches(dir, [
      { branch: "feat/AUTH-1-base", parent: "main" },
      { branch: "feat/AUTH-1-api", parent: "feat/AUTH-1-base" },
    ]);
    expect(out.every((r) => !r.error)).toBe(true);
    expect(git("branch --format='%(refname:short)'").split("\n")).toContain("feat/AUTH-1-api");
  });

  test("localStackBranches finds the closest parent for branches with commits", () => {
    git("checkout -q feat/AUTH-1-base"); commit("base work");
    git("checkout -q -B feat/AUTH-1-api feat/AUTH-1-base"); commit("api work");
    const stack = buildStack({ id: "AUTH-1", ticketId: "AUTH-1", crs: [cr("#1", "feat/AUTH-1-base", "main")], base: "main" });
    const found = localStackBranches({
      cwd: dir, stack, localBranches: ["main", "feat/AUTH-1-base", "feat/AUTH-1-api"],
      allCRs: [cr("#1", "feat/AUTH-1-base", "main")], currentBranch: "feat/AUTH-1-api",
    });
    expect(found).toEqual([{ branch: "feat/AUTH-1-api", parent: "feat/AUTH-1-base" }]);
  });
});

describe("unwired MCP adapters", () => {
  test("report no capabilities, so transport selection never picks them", async () => {
    const { LinearMCPAdapter } = await import("@/transports/linear/mcp-adapter.ts");
    const { JiraMCPAdapter } = await import("@/transports/jira/mcp-adapter.ts");
    expect(new LinearMCPAdapter().capabilities().canFindTickets).toBe(false);
    expect(new JiraMCPAdapter().capabilities().canFindTickets).toBe(false);
  });
});
