import { describe, test, expect } from "bun:test";
import { mapNaturalLanguage, mappingExamples, mappingRows } from "@/core/workflow/nl.ts";
import { nlTable } from "@/integrations/nl-table.ts";
import { readFileSync } from "node:fs";
import { gitProviderFor, extractTickets } from "@/git/providers.ts";
import { branchTicketRef, ticketIdFromBranch } from "@/core/discovery/git.ts";
import { generateIntegrations } from "@/integrations/generate.ts";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

describe("natural language map (spec §19, §39)", () => {
  const cases: [string, string][] = [
    ["gh stack", "stack status"],
    ["git stack", "stack status"],
    ["pr stack", "stack status"],
    ["show my PR stack", "stack status"],
    ["show my stack", "stack status"],
    ["what's in this stack?", "stack status"],
    ["what PR comes next?", "stack next"],
    ["create a PR stack", "stack create"],
    ["create a stack for this work", "stack create"],
    ["continue the stack", "stack create --add-current"],
    ["add this branch to the stack", "stack create --add-current"],
    ["push the stack", "stack push"],
    ["update the stack", "stack update"],
    ["sync the stack", "stack sync"],
    ["rebase the stack", "stack rebase"],
    ["create a branch for this", "branch"],
    ["create the PR", "pr"],
    ["open a PR", "pr"],
  ];
  for (const [input, expected] of cases) {
    test(`"${input}" → ${expected}`, () => {
      expect(mapNaturalLanguage(input)).toBe(expected);
    });
  }
  test("gh stack never maps to a native command", () => {
    expect(mapNaturalLanguage("gh stack")).not.toContain("gh ");
  });

  test("every documented phrase still maps to its own command", () => {
    // The generated table is built from these examples, so this is what stops the
    // documentation from drifting away from the matcher.
    for (const { phrase, command } of mappingExamples()) {
      expect(mapNaturalLanguage(phrase)).toBe(command);
    }
  });

  test("the generated table is derived from the rules, not hand-written", () => {
    const table = nlTable();
    for (const row of mappingRows()) {
      expect(table).toContain(row.says);
      expect(table).toContain(row.run);
    }
    // A pipe inside a cell used to break the markdown table.
    for (const line of table.split("\n").slice(2)) {
      expect(line.split("|").length).toBe(4);
    }
  });
});

describe("GitHub/GitLab terminology (spec §40)", () => {
  test("GitHub = Pull Request / PR", () => {
    const g = gitProviderFor("github");
    expect(g.crNoun()).toBe("Pull Request");
    expect(g.crShort()).toBe("PR");
  });
  test("GitLab = Merge Request / MR", () => {
    const g = gitProviderFor("gitlab");
    expect(g.crNoun()).toBe("Merge Request");
    expect(g.crShort()).toBe("MR");
  });
  test("ticket extraction from PR body", () => {
    expect(extractTickets("Closes AUTH-421 and fixes #102")).toContain("AUTH-421");
    expect(extractTickets("Closes AUTH-421 and fixes #102")).toContain("#102");
  });
});

describe("ticket id from branch name", () => {
  test("a provider key is certain", () => {
    expect(branchTicketRef("feat/AUTH-421-api")).toEqual({ id: "AUTH-421", isCertain: true });
  });

  test("an explicit hash is certain and keeps its #", () => {
    // The id must match the shape providers return (`#42`), or the lookup never hits.
    expect(branchTicketRef("fix/#42-reset")).toEqual({ id: "#42", isCertain: true });
  });

  test("the `gh issue develop` convention is recognized but uncertain", () => {
    expect(branchTicketRef("42-reset-emails")).toEqual({ id: "#42", isCertain: false });
    expect(branchTicketRef("fix/42-reset")).toEqual({ id: "#42", isCertain: false });
  });

  test("a leading number that is really a year is flagged uncertain, not trusted", () => {
    expect(branchTicketRef("feat/2024-migration")).toEqual({ id: "#2024", isCertain: false });
  });

  test("no ticket signal yields null", () => {
    expect(branchTicketRef("feat/password-reset")).toBeNull();
    expect(branchTicketRef("main")).toBeNull();
  });

  test("ticketIdFromBranch exposes just the id", () => {
    expect(ticketIdFromBranch("feat/AUTH-421-api")).toBe("AUTH-421");
    expect(ticketIdFromBranch("main")).toBeNull();
  });
});

describe("multi-harness integrations share one config (Scenario E)", () => {
  test("generates all harness files", () => {
    const dir = mkdtempSync(join(tmpdir(), "tf-int-"));
    try {
      const created = generateIntegrations(dir, ["codex", "claude-code", "opencode", "cursor", "gemini", "generic"]);
      expect(created).toContain(".agents/skills/keelson/SKILL.md");
      expect(created).toContain(".claude/skills/keelson/SKILL.md");
      expect(created).toContain(".opencode/skills/keelson/SKILL.md");
      expect(created).toContain(".cursor/rules/keelson.mdc");
      expect(created).toContain(".gemini/skills/keelson/SKILL.md");
      expect(created).toContain("KEELSON.md");
      for (const rel of created) expect(existsSync(join(dir, rel))).toBe(true);

      // The skill must teach the decision protocol, or an agent reading only the
      // skill will never know the ask exists.
      const skill = readFileSync(join(dir, ".claude/skills/keelson/SKILL.md"), "utf8");
      expect(skill).toContain('status: "ask"');
      expect(skill).toContain("exit code 3");
      expect(skill).toContain("Never invent, guess or infer a ticket id");
      expect(skill).toContain("ticket-unknown");
      expect(skill).toContain("--create-ticket --yes");
      expect(skill).toContain("do **not** add a `Closes` line yourself".replace("do", "Do"));
      expect(skill).toContain(nlTable());
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
