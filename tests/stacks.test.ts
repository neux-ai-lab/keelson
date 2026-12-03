import { describe, test, expect } from "bun:test";
import { buildDependencies, buildStack, orderStack, stackForBranch } from "@/core/graph/stacks.ts";
import { nextInStack, prevInStack } from "@/core/graph/dependencies.ts";
import { renderStack } from "@/core/graph/render.ts";
import { planStackPush, planStackUpdate, stackNext, stackPrev } from "@/core/workflow/stacks.ts";
import { planParentMergedTransitions, formatPlan } from "@/core/policies/safety.ts";
import type { ChangeRequest } from "@/core/models.ts";

const cr = (id: string, head: string, base: string, state: ChangeRequest["state"] = "open"): ChangeRequest => ({
  id, number: Number(id.replace(/^[#!]/, "")), title: head, head, base, state, ticketIds: ["AUTH-421"], host: "github",
});

// Scenario C / I: main → base → api → ui
const chain = () => [
  cr("#100", "feature/AUTH-421-base", "main"),
  cr("#101", "feature/AUTH-421-api", "feature/AUTH-421-base"),
  cr("#102", "feature/AUTH-421-ui", "feature/AUTH-421-api"),
];

describe("stack detection (spec §16, §20; Scenario I)", () => {
  test("base↔head chain → ordered stack + depends_on edges", () => {
    const crs = chain();
    const deps = buildDependencies(crs);
    expect(deps).toContainEqual({ from: "#101", to: "#100", kind: "depends_on" });
    expect(deps).toContainEqual({ from: "#102", to: "#101", kind: "depends_on" });
    const ordered = orderStack(crs).map((c) => c.id);
    expect(ordered).toEqual(["#100", "#101", "#102"]);
  });
  test("stackForBranch finds whole stack from middle branch", () => {
    const found = stackForBranch(chain(), "feature/AUTH-421-api").map((c) => c.id);
    expect(found).toEqual(["#100", "#101", "#102"]);
  });
  test("stack model shape (§17)", () => {
    const s = buildStack({ id: "AUTH-421", ticketId: "AUTH-421", crs: chain(), base: "main" });
    expect(s.base).toBe("main");
    expect(s.items.map((i) => i.order)).toEqual([1, 2, 3]);
    expect(s.items[1]!.base).toBe("feature/AUTH-421-base");
    expect(s.dependencies.length).toBeGreaterThan(0);
  });
});

describe("stack status render (spec §23)", () => {
  test("renders tree + current/parent/next/ticket", () => {
    const crs = chain();
    const stack = buildStack({ id: "AUTH-421", ticketId: "AUTH-421", ticketTitle: "Authentication", crs, base: "main" });
    const text = renderStack({ stack, currentBranch: "feature/AUTH-421-api", currentCR: "#101", host: "github" });
    expect(text).toContain("AUTH-421");
    expect(text).toContain("main");
    expect(text).toContain("#101");
    expect(text).toContain("Current branch");
    expect(text).toContain("Parent");
    expect(text).toContain("Next");
    expect(text).toContain("Ticket");
  });
  test("GitLab renders !-ids (Scenario K)", () => {
    const crs: ChangeRequest[] = [{ ...cr("#100", "auth-base", "main"), id: "!100", number: 100, host: "gitlab" }];
    const stack = buildStack({ id: "AUTH-421", crs, base: "main" });
    const text = renderStack({ stack, host: "gitlab" });
    expect(text).toContain("!100");
  });
});

describe("stack next/previous (spec §28, §29; Scenario O)", () => {
  test("next + previous navigate dependency-aware", () => {
    const crs = chain();
    const stack = buildStack({ id: "AUTH-421", crs, base: "main" });
    const n = stackNext(stack, "#101", crs);
    expect(n.next?.id).toBe("#102");
    const p = stackPrev(stack, "#101", crs);
    expect(p.prev?.id).toBe("#100");
  });
  test("top of stack → no next; bottom → no prev", () => {
    const ids = ["#100", "#101"];
    expect(nextInStack(ids, "#101")).toBeNull();
    expect(prevInStack(ids, "#100")).toBeNull();
  });
});

describe("parent merged transition (spec §27; Scenario L)", () => {
  test("merged parent proposes retarget, never silent", () => {
    const crs = [cr("#100", "feature/AUTH-421-base", "main", "merged"), cr("#101", "feature/AUTH-421-api", "feature/AUTH-421-base")];
    const stack = buildStack({ id: "AUTH-421", crs, base: "main" });
    const t = planParentMergedTransitions(stack);
    expect(t.length).toBe(1);
    expect(t[0]!.changeRequest).toBe("#101");
    expect(t[0]!.to).toBe("main");
    const text = formatPlan(t);
    expect(text).toContain("No changes have been applied");
    expect(text).toContain("Apply?");
  });
  test("planStackUpdate wraps safety plan", () => {
    const stack = buildStack({ id: "S", crs: chain(), base: "main" });
    const { transitions } = planStackUpdate(stack);
    expect(transitions).toEqual([]);
  });
});

describe("stack push plan (Scenario N)", () => {
  test("creates missing PRs in order, skips existing (no duplicates)", () => {
    const stack = buildStack({ id: "AUTH-421", crs: chain(), base: "main" });
    const existing = [chain()[0]!];
    const plan = planStackPush(stack, ["feature/AUTH-421-base"], existing);
    expect(plan.orderedBranches).toEqual(["feature/AUTH-421-base", "feature/AUTH-421-api", "feature/AUTH-421-ui"]);
    expect(plan.toCreate.map((c) => c.head)).toEqual(["feature/AUTH-421-api", "feature/AUTH-421-ui"]);
    expect(plan.toCreate[0]!.base).toBe("feature/AUTH-421-base");
    expect(plan.skipped).toEqual(["feature/AUTH-421-base"]);
  });
});
