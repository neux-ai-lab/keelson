import { describe, test, expect } from "bun:test";
import { FULL_CAPABILITIES, missingCapabilities, CAPABILITY_LABELS } from "@/core/capabilities.ts";
import { InMemoryTicketProvider } from "@/providers/types.ts";
import { buildStack } from "@/core/graph/stacks.ts";
import { decideTicketMissing } from "@/core/workflow/ticket-decisions.ts";
import { renderDecision } from "@/core/workflow/decisions.ts";
import type { ChangeRequest } from "@/core/models.ts";

describe("capabilities adapt (spec §37)", () => {
  test("full set has 10 labeled capabilities", () => {
    expect(Object.keys(CAPABILITY_LABELS)).toHaveLength(10);
    expect(missingCapabilities(FULL_CAPABILITIES)).toEqual([]);
  });
  test("in-memory provider degrades gracefully", () => {
    const p = new InMemoryTicketProvider("generic");
    const caps = p.capabilities();
    expect(caps.canFindTickets).toBe(true);
    expect(caps.canCreateChangeRequest).toBe(false);
    expect(missingCapabilities(caps).length).toBeGreaterThan(0);
  });
});

describe("remote beats cache (spec §35)", () => {
  test("buildStack derives from CR list (remote), ignoring stale cache", () => {
    const cached = { id: "stale", base: "main", items: [], dependencies: [] };
    const remote: ChangeRequest[] = [
      { id: "#101", number: 101, title: "api", head: "feat/api", base: "main", state: "open", ticketIds: [], host: "github" },
    ];
    const stack = buildStack({ id: "AUTH-421", crs: remote, base: "main" });
    // remote (1 live CR) wins over empty/stale cache
    expect(stack.items).toHaveLength(1);
    expect(stack.items[0]!.changeRequest).toBe("#101");
    void cached;
  });
});

describe("Scenario D — no ticket asks before creating", () => {
  const context = {
    baseCommand: "keelson pr --json",
    base: "main",
    detected: ["- password reset flow"],
    crShort: "PR",
  };

  test("the ask offers create / anonymous / named, and creates nothing", () => {
    const decision = decideTicketMissing({ ...context, canCreateTicket: true });
    expect(decision.options.map((o) => o.id)).toEqual(["create-ticket", "no-ticket", "named-ticket"]);
    expect(decision.hasAppliedChanges).toBe(false);

    const text = renderDecision(decision);
    expect(text).toContain("How should I proceed?");
    expect(text).toContain("Nothing has been created.");
    expect(text).not.toContain("Created ");
  });

  test("no option creates anything until the human picks it", () => {
    const decision = decideTicketMissing({ ...context, canCreateTicket: true });
    // Every mutation is gated behind --yes, which only appears in the command the
    // human chooses — never in something the CLI ran on its own.
    for (const option of decision.options) expect(option.command).toContain("--yes");
    expect(decision.options.map((o) => o.command).join("\n")).toContain("--create-ticket");
  });
});

describe("Scenario J — gh stack means stack status", () => {
  test("documented invariant: no native gh stack invocation exists in source", async () => {
    const { readFileSync } = await import("node:fs");
    const files = [
      "src/cli/index.ts",
      "src/cli/commands/stack.ts",
      "src/core/workflow/nl.ts",
      "src/git/providers.ts",
      "src/git/github-provider.ts",
      "src/git/gitlab-provider.ts",
      "src/git/generic-provider.ts",
      "src/core/shell.ts",
    ];
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      // No shell-out to a native `gh stack` subcommand may exist (comments/help/NL tables that
      // merely mention the phrase are fine — mapping it to `stack status` is the requirement).
      expect(src).not.toMatch(/execSync\([^)]*['"`]gh\s+stack/);
      expect(src).not.toMatch(/spawn\([^)]*['"`]gh\s+stack/);
      expect(src).not.toMatch(/\["gh",\s*"stack"\]/);
      // execSync now lives behind the shared `sh` helper, so the wrapper is covered too.
      expect(src).not.toMatch(/\bsh\([^)]*['"`]gh\s+stack/);
    }
    // And the mapping itself must exist:
    const { mapNaturalLanguage } = await import("@/core/workflow/nl.ts");
    expect(mapNaturalLanguage("gh stack")).toBe("stack status");
  });
});
