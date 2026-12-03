// The decision envelope is the agent-facing contract: every option must be
// executable as given, and an ask must never look like it changed something.
import { describe, test, expect } from "bun:test";
import type { DecisionContext } from "@/core/workflow/decisions.ts";
import { optionById, renderDecision } from "@/core/workflow/decisions.ts";
import {
  decideTicketCandidates,
  decideTicketMissing,
  decideTicketUnknown,
} from "@/core/workflow/ticket-decisions.ts";
import type { Ticket } from "@/core/models.ts";

const T = (id: string, title: string): Ticket => ({ id, title, provider: "github-issues" });

const ctx = (over: Partial<DecisionContext> = {}): DecisionContext => ({
  baseCommand: "keelson pr --json",
  base: "main",
  detected: ["- branch: feat/reset", "- base: main (2 files, 1 commits)"],
  crShort: "PR",
  ...over,
});

describe("every option is executable", () => {
  test("candidates: one option per ticket, each carrying its id", () => {
    const d = decideTicketCandidates([T("#42", "Reset emails"), T("#43", "OTP retry")], ctx());
    expect(optionById(d, "ticket:#42")?.command).toContain('--ticket "#42"');
    expect(optionById(d, "ticket:#43")?.command).toContain('--ticket "#43"');
    for (const option of d.options) {
      expect(option.command.length).toBeGreaterThan(0);
      expect(option.command.startsWith("keelson ")).toBe(true);
    }
  });

  test("the re-invocation prefix and the base survive into every command", () => {
    const d = decideTicketCandidates([T("#42", "x")], ctx({ baseCommand: "keelson pr --json", base: "dev" }));
    for (const option of d.options) {
      expect(option.command).toContain("--json");
      expect(option.command).toContain("--base dev");
      // A duplicated --base would make flag() ignore the option's own value.
      expect(option.command.match(/--base /g)).toHaveLength(1);
    }
  });

  test("option ids are stable, documented strings", () => {
    const d = decideTicketMissing({ ...ctx(), canCreateTicket: true });
    expect(d.options.map((o) => o.id)).toEqual(["create-ticket", "no-ticket", "named-ticket"]);
  });

  test("a placeholder option is flagged so the agent knows not to invent a value", () => {
    const d = decideTicketMissing({ ...ctx(), canCreateTicket: true });
    const named = optionById(d, "named-ticket");
    expect(named?.placeholder).toBe("TICKET_ID");
    expect(named?.command).toContain("<TICKET_ID>");
  });
});

describe("the create option is offered only when it is real", () => {
  test("dropped when the provider cannot create tickets", () => {
    const d = decideTicketMissing({ ...ctx(), canCreateTicket: false });
    expect(optionById(d, "create-ticket")).toBeNull();
    expect(d.detected.join("\n")).toContain("cannot create tickets");
  });

  test("never offered when the provider could not be searched at all", () => {
    const d = decideTicketUnknown({ ...ctx(), reason: "gh not found in PATH" });
    expect(optionById(d, "create-ticket")).toBeNull();
    expect(d.options.map((o) => o.id)).toEqual(["named-ticket", "no-ticket"]);
    expect(d.detected.join("\n")).toContain("gh not found in PATH");
  });
});

describe("an ask never claims to have changed anything", () => {
  test("hasAppliedChanges is false on every builder", () => {
    expect(decideTicketCandidates([T("#1", "a")], ctx()).hasAppliedChanges).toBe(false);
    expect(decideTicketMissing({ ...ctx(), canCreateTicket: true }).hasAppliedChanges).toBe(false);
    expect(decideTicketUnknown({ ...ctx(), reason: "x" }).hasAppliedChanges).toBe(false);
  });

  test("prose rendering states it", () => {
    const text = renderDecision(decideTicketMissing({ ...ctx(), canCreateTicket: true }));
    expect(text).toContain("Nothing has been created.");
  });
});

describe("prose rendering is complete", () => {
  test("contains the question, every label and every command", () => {
    const d = decideTicketCandidates([T("#42", "Reset emails")], ctx());
    const text = renderDecision(d);
    expect(text).toContain(d.question);
    for (const option of d.options) {
      expect(text).toContain(option.label);
      expect(text).toContain(option.command);
    }
    expect(text).toContain("- branch: feat/reset");
  });

  test("options are numbered from 1", () => {
    const text = renderDecision(decideTicketUnknown({ ...ctx(), reason: "x" }));
    expect(text).toContain("1. Attach a ticket the user names");
    expect(text).toContain("2. Open the PR with no ticket");
  });
});

describe("the host's noun is used, not a hardcoded PR", () => {
  test("GitLab decisions say MR", () => {
    const d = decideTicketMissing({ ...ctx({ crShort: "MR" }), canCreateTicket: true });
    const anonymous = optionById(d, "no-ticket");
    expect(anonymous?.label).toBe("Open the MR with no ticket");
    expect(anonymous?.label).not.toContain("PR");
  });
});
