// Regressions for the full-code review (2026-11-30).
import { describe, test, expect } from "bun:test";
import { execSync } from "node:child_process";
import { shellQuote } from "@/core/shell.ts";
import { findBranchesForTicket, findCRsForTicket, mentionsTicketId } from "@/core/policies/duplicates.ts";
import { buildStack, stackCandidates, stackForBranch } from "@/core/graph/stacks.ts";
import { planParentMergedTransitions } from "@/core/policies/safety.ts";
import { quoteId } from "@/core/workflow/ticket-decisions.ts";
import type { ChangeRequest } from "@/core/models.ts";

const cr = (id: string, head: string, base: string, state: ChangeRequest["state"] = "open"): ChangeRequest => ({
  id, number: Number(id.replace(/^[#!]/, "")), title: head, head, base, state, ticketIds: [], host: "github",
});

const echo = (arg: string): string => execSync(`printf %s ${arg}`, { encoding: "utf8", env: { HOME: "/home/x" } });

describe("shellQuote", () => {
  test("keeps $, backticks, $() and quotes literal", () => {
    for (const value of ["fix `rm -rf build` handling", "$HOME", "$(whoami)", "it's \"quoted\"", ""]) {
      expect(echo(shellQuote(value))).toBe(value);
    }
  });
});

describe("quoteId", () => {
  test("plain ids stay bare, #ids double-quoted, shell metachars single-quoted", () => {
    expect(quoteId("AUTH-42")).toBe("AUTH-42");
    expect(quoteId("#42")).toBe('"#42"');
    expect(echo(quoteId("$X-1"))).toBe("$X-1");
  });
});

describe("ticket id matching is whole-id", () => {
  test("AUTH-42 does not match AUTH-421", () => {
    expect(mentionsTicketId("feat/AUTH-421-x", "AUTH-42")).toBe(false);
    expect(mentionsTicketId("feat/AUTH-42-x", "AUTH-42")).toBe(true);
    expect(mentionsTicketId("Closes #42", "#4")).toBe(false);
  });
  test("branch and CR lookups use it", () => {
    const branches = [{ name: "feat/AUTH-421-x", isCurrent: false }];
    expect(findBranchesForTicket(branches, "AUTH-42")).toEqual([]);
    expect(findCRsForTicket([cr("#1", "feat/AUTH-421-x", "main")], "AUTH-42")).toEqual([]);
  });
});

describe("stack planning sees merged parents", () => {
  test("closed CRs dropped; live CR wins over merged one on the same branch", () => {
    const out = stackCandidates([
      cr("#1", "a", "main", "merged"),
      cr("#2", "a", "main", "open"),
      cr("#3", "b", "main", "closed"),
    ]);
    expect(out.map((c) => c.id)).toEqual(["#2"]);
  });
  test("merged parent from the all-states listing yields a retarget", () => {
    const crs = stackCandidates([cr("#100", "base", "main", "merged"), cr("#101", "api", "base")]);
    const stack = buildStack({ id: "S", crs: stackForBranch(crs, "api"), base: "main" });
    const transitions = planParentMergedTransitions(stack);
    expect(transitions.map((t) => [t.changeRequest, t.to])).toEqual([["#101", "main"]]);
  });
});
