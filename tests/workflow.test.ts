// Branch and change-request planning: reuse before create, ask before guessing.
import { describe, test, expect } from "bun:test";
import { planBranch } from "@/core/workflow/branches.ts";
import { planChangeRequest } from "@/core/workflow/change-requests.ts";
import type { Branch, ChangeRequest, Ticket } from "@/core/models.ts";

const T = (id: string, title: string): Ticket => ({ id, title, provider: "linear" });

describe("branch planning (spec §14)", () => {
  const ticket = T("AUTH-421", "Add Google OAuth");
  test("reuses existing branch for ticket", () => {
    const branches: Branch[] = [{ name: "feat/AUTH-421-google-oauth" }];
    const p = planBranch({ ticket, branches });
    expect(p.action).toBe("reuse");
  });
  test("creates per format when none exists", () => {
    const p = planBranch({ ticket, branches: [] });
    expect(p.action).toBe("create");
    if (p.action === "create") {
      expect(p.branch).toContain("AUTH-421");
      expect(p.branch.startsWith("feat/")).toBe(true);
    }
  });
  test("no duplicate: current branch reused", () => {
    const branches: Branch[] = [{ name: "feat/AUTH-421-google-oauth" }];
    const p = planBranch({ ticket, branches, currentBranch: "feat/AUTH-421-google-oauth" });
    expect(p.action).toBe("reuse");
  });
  test("multiple branches → ask", () => {
    const branches: Branch[] = [{ name: "feat/AUTH-421-a" }, { name: "feat/AUTH-421-b" }];
    expect(planBranch({ ticket, branches }).action).toBe("ask");
  });
  test("no-ticket → work/ branch", () => {
    const p = planBranch({ ticket: null, shouldSkipTicket: true, branches: [] });
    expect(p.action).toBe("create-no-ticket");
  });
});

describe("multi-PR + existing-PR reuse (spec §15, §30, §31; Scenarios G, H)", () => {
  const cr = (id: string, head: string, title: string, state: ChangeRequest["state"] = "open"): ChangeRequest => ({
    id, number: Number(id.replace("#", "")), title, head, base: "main", state, ticketIds: ["AUTH-421"], host: "github",
  });
  test("Scenario G: current branch already has PR → reuse, no duplicate", () => {
    const p = planChangeRequest({
      branch: "feature/AUTH-421-ui", ticket: T("AUTH-421", "Auth"),
      allCRs: [cr("#102", "feature/AUTH-421-ui", "UI")],
    });
    expect(p.action).toBe("reuse");
  });
  test("Scenario H: 3 open PRs, new branch → ask (offer 4th PR)", () => {
    const p = planChangeRequest({
      branch: "feature/AUTH-421-docs", ticket: T("AUTH-421", "Auth"),
      allCRs: [cr("#100", "b1", "Backend"), cr("#101", "b2", "Migration"), cr("#102", "b3", "Frontend")],
    });
    expect(p.action).toBe("ask");
    if (p.action === "ask") expect(p.decision.question).toContain("3 open PRs");
  });
  test("one ticket → one PR: create with ticket link", () => {
    const p = planChangeRequest({ branch: "feat/AUTH-421-x", ticket: T("AUTH-421", "Auth"), allCRs: [] });
    expect(p.action).toBe("create");
    if (p.action === "create") {
      expect(p.title).toContain("AUTH-421");
      expect(p.body).toContain("AUTH-421");
    }
  });
});

describe("the ticket link appears exactly once", () => {
  const T = (id: string, title: string): Ticket => ({ id, title, provider: "github-issues" });

  test("core composes it, so a GitHub PR body links once", () => {
    const p = planChangeRequest({
      branch: "fix/42-reset", ticket: T("#42", "Reset emails"), allCRs: [],
      linkStyle: "github-closes", files: ["src/a.ts"], commits: ["c1"],
    });
    expect(p.action).toBe("create");
    if (p.action !== "create") return;
    // Regression guard: the git providers used to append a second line of their own.
    expect(p.body.match(/Closes/g)).toHaveLength(1);
    expect(p.body.startsWith("Closes #42")).toBe(true);
  });

  test("an anonymous PR body has no link line at all", () => {
    const p = planChangeRequest({ branch: "work/x", ticket: null, allCRs: [], linkStyle: "github-closes" });
    if (p.action !== "create") return;
    expect(p.body).not.toContain("Closes");
    expect(p.body).not.toContain("Refs");
  });

  test("a Jira ticket never claims the PR will close it", () => {
    const p = planChangeRequest({
      branch: "feat/PROJ-7-x", ticket: T("PROJ-7", "Thing"), allCRs: [], linkStyle: "jira-key",
    });
    if (p.action !== "create") return;
    expect(p.body).toContain("Relates to PROJ-7");
    expect(p.body).not.toContain("Closes");
  });
});

describe("sibling CRs offer actionable choices", () => {
  const T = (id: string, title: string): Ticket => ({ id, title, provider: "github-issues" });
  const sibling: ChangeRequest = {
    id: "#102", number: 102, title: "UI", head: "feat/AUTH-421-ui", base: "main",
    state: "open", ticketIds: ["AUTH-421"], host: "github",
  };

  test("offers a separate CR, stacking on each sibling, and inspecting", () => {
    const p = planChangeRequest({
      branch: "feat/AUTH-421-docs", ticket: T("AUTH-421", "Auth"), allCRs: [sibling],
      decisionContext: { baseCommand: "keelson pr --json", detected: [], crShort: "PR" },
    });
    expect(p.action).toBe("ask");
    if (p.action !== "ask") return;
    expect(p.decision.options.map((o) => o.id)).toEqual(["new-cr", "cr:#102", "inspect"]);
    // Stacking must retarget the base to the sibling's head, with no duplicate flag.
    const stackOption = p.decision.options[1];
    expect(stackOption?.command).toContain("--base feat/AUTH-421-ui");
    expect(stackOption?.command.match(/--base /g)).toHaveLength(1);
  });

  test("the sibling CRs are listed as evidence", () => {
    const p = planChangeRequest({
      branch: "feat/AUTH-421-docs", ticket: T("AUTH-421", "Auth"), allCRs: [sibling],
    });
    if (p.action !== "ask") return;
    expect(p.decision.detected.join("\n")).toContain("#102 feat/AUTH-421-ui — UI");
  });
});

