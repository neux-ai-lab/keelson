// End-to-end: does `pr` actually reach the ticket question, and does answering it
// produce the right PR? Nothing else pinned this — the previous Scenario D test only
// asserted a substring of one formatter.
import { describe, test, expect } from "bun:test";
import { argsFromCommand, arrange, decisionOf, ghCalls, makeBareDir, runJson } from "./pr-flow-harness.ts";

const NO_PRS = { "pr list": "[]" };
const CREATED_PR = { "pr create": "https://github.com/o/r/pull/7" };

describe("no ticket found", () => {
  test("asks, offers three options, and creates nothing", async () => {
    arrange({ responses: { ...NO_PRS, "issue list": "[]" } });
    const { json, exitCode } = await runJson(["pr"]);

    expect(json["status"]).toBe("ask");
    expect(exitCode).toBe(3);
    const decision = decisionOf(json);
    expect(decision.kind).toBe("ticket-missing");
    expect(decision.options.map((o) => o.id)).toEqual(["create-ticket", "no-ticket", "named-ticket"]);
    expect(ghCalls()).not.toContain("pr create");
  });
});

describe("several tickets match", () => {
  const twoIssues = {
    ...NO_PRS,
    "issue list": JSON.stringify([
      { number: 42, title: "Password reset emails never arrive", url: "https://e/42" },
      { number: 43, title: "OTP retry", url: "https://e/43" },
    ]),
  };

  test("asks which one, with an option per ticket", async () => {
    arrange({ responses: twoIssues });
    const { json, exitCode } = await runJson(["pr"]);

    expect(exitCode).toBe(3);
    const decision = decisionOf(json);
    expect(decision.kind).toBe("ticket-candidates");
    expect(decision.options[0]?.command).toContain('--ticket "#42"');
    expect(decision.options[1]?.command).toContain('--ticket "#43"');
    expect(ghCalls()).not.toContain("pr create");
  });

  test("replaying the chosen option creates the PR, linking the ticket exactly once", async () => {
    arrange({
      responses: {
        ...twoIssues,
        ...CREATED_PR,
        "issue view": JSON.stringify({
          number: 42, title: "Password reset emails never arrive", url: "https://e/42", body: "b", state: "open",
        }),
      },
    });
    const asked = await runJson(["pr"]);
    const chosen = decisionOf(asked.json).options[0];
    expect(chosen?.id).toBe("ticket:#42");

    const applied = await runJson(["pr", ...argsFromCommand(chosen?.command ?? "")]);
    expect(applied.json["status"]).toBe("created");
    expect(applied.exitCode).toBe(0);
    // The real issue title is recovered, not the id echoed back as a title.
    expect(applied.json["ticket"]).toMatchObject({ id: "#42", title: "Password reset emails never arrive" });

    const calls = ghCalls();
    expect(calls).toContain("pr create");
    // Regression guard: the git provider used to append a second Closes line.
    expect(calls.match(/Closes #42/g)).toHaveLength(1);
  });
});

describe("a ticket id in the branch name", () => {
  test("is used once verified, and nothing is created without --yes", async () => {
    arrange({
      branch: "fix/42-reset",
      responses: {
        ...NO_PRS,
        "issue view": JSON.stringify({ number: 42, title: "Password reset", url: "https://e/42", body: "", state: "open" }),
      },
    });
    const { json, exitCode } = await runJson(["pr"]);

    expect(json["status"]).toBe("plan");
    expect(exitCode).toBe(0);
    expect(json["ticket"]).toMatchObject({ id: "#42" });
    expect(ghCalls()).not.toContain("pr create");
  });
});

describe("anonymous PR", () => {
  test("--no-ticket --yes creates a PR with no link line", async () => {
    arrange({ responses: { ...NO_PRS, ...CREATED_PR, "issue list": "[]" } });
    const { json, exitCode } = await runJson(["pr", "--no-ticket", "--yes"]);

    expect(json["status"]).toBe("created");
    expect(exitCode).toBe(0);
    expect(json["ticket"]).toBeNull();
    const calls = ghCalls();
    expect(calls).toContain("pr create");
    expect(calls).not.toContain("Closes");
  });
});

describe("create the ticket from the diff", () => {
  const withCreate = {
    ...NO_PRS,
    ...CREATED_PR,
    "issue list": "[]",
    "issue create": "https://github.com/o/r/issues/99",
  };

  test("--create-ticket --yes creates the ticket first, then the PR", async () => {
    arrange({ responses: withCreate });
    const { json, exitCode } = await runJson(["pr", "--create-ticket", "--yes"]);

    expect(json["status"]).toBe("created");
    expect(exitCode).toBe(0);
    expect(json["ticketCreated"]).toMatchObject({ id: "#99" });

    const calls = ghCalls();
    expect(calls.indexOf("issue create")).toBeGreaterThan(-1);
    expect(calls.indexOf("issue create")).toBeLessThan(calls.indexOf("pr create"));
    // The drafted title comes from a commit that really exists in the fixture.
    expect(calls).toContain("add OTP retry to the mailer");
    expect(calls.match(/Closes #99/g)).toHaveLength(1);
  });

  test("--create-ticket without --yes plans and creates nothing", async () => {
    arrange({ responses: withCreate });
    const { json, exitCode } = await runJson(["pr", "--create-ticket"]);

    expect(json["status"]).toBe("plan");
    expect(exitCode).toBe(0);
    expect(ghCalls()).not.toContain("issue create");
  });
});

describe("the provider cannot be reached", () => {
  test("a failing gh: warns, never offers to create, does not crash", async () => {
    arrange({ responses: {}, isGhBroken: true });
    const { json, exitCode } = await runJson(["pr"]);

    expect(exitCode).toBe(3);
    const decision = decisionOf(json);
    expect(decision.kind).toBe("ticket-unknown");
    // "Could not look" must never invite creating a possibly-duplicate ticket.
    expect(decision.options.map((o) => o.id)).not.toContain("create-ticket");
    expect((json["warnings"] as string[]).length).toBeGreaterThan(0);
  });
});

describe("the ticket already has an open PR elsewhere", () => {
  test("asks how this branch relates, and creates nothing", async () => {
    arrange({
      branch: "fix/42-docs",
      responses: {
        "issue view": JSON.stringify({ number: 42, title: "Password reset", url: "https://e/42", body: "", state: "open" }),
        "pr list": JSON.stringify([
          {
            number: 102, title: "UI", headRefName: "fix/42-ui", baseRefName: "main",
            state: "OPEN", isDraft: false, url: "https://e/pr/102", body: "Closes #42",
          },
        ]),
      },
    });
    const { json, exitCode } = await runJson(["pr"]);

    expect(exitCode).toBe(3);
    const decision = decisionOf(json);
    expect(decision.kind).toBe("cr-siblings");
    expect(decision.options.map((o) => o.id)).toContain("cr:#102");
    expect(ghCalls()).not.toContain("pr create");
  });
});

describe("conflicting flags", () => {
  test("--ticket with --no-ticket is a usage error", async () => {
    arrange({ responses: NO_PRS });
    const { json, exitCode } = await runJson(["pr", "--ticket", "#42", "--no-ticket"]);

    expect(json["status"]).toBe("error");
    expect(exitCode).toBe(2);
    expect((json["warnings"] as string[]).join(" ")).toContain("mutually exclusive");
  });
});

describe("outside a git repository", () => {
  test("--json stays parseable: no tool stderr leaks into stdout", async () => {
    // `git diff ... || git diff ... || true` put the stderr redirect on the last
    // command only, so git's usage text used to be printed before the JSON.
    makeBareDir();
    const { json, exitCode } = await runJson(["pr"]);

    expect(exitCode).toBe(3);
    expect(decisionOf(json).kind).toBe("ticket-missing");
    expect(json["plan"]).toBeNull();
  });
});
