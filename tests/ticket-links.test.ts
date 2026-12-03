// The link line is a promise about what will happen when the PR merges, so the
// provider × host matrix is pinned explicitly.
import { describe, test, expect } from "bun:test";
import { linkStyleFor, ticketLinkLine } from "@/core/workflow/ticket-links.ts";
import type { Ticket } from "@/core/models.ts";

const T = (id: string, url?: string): Ticket => ({ id, title: "t", provider: "generic", url });

describe("style selection", () => {
  test("github-issues on github auto-closes", () => {
    expect(linkStyleFor({ provider: "github-issues", host: "github" })).toBe("github-closes");
  });
  test("github-issues on gitlab cannot close across hosts", () => {
    expect(linkStyleFor({ provider: "github-issues", host: "gitlab" })).toBe("reference");
  });
  test("linear closes only through its github integration", () => {
    expect(linkStyleFor({ provider: "linear", host: "github" })).toBe("linear-magic");
    expect(linkStyleFor({ provider: "linear", host: "gitlab" })).toBe("reference");
  });
  test("jira never closes from a PR body", () => {
    expect(linkStyleFor({ provider: "jira", host: "github" })).toBe("jira-key");
    expect(linkStyleFor({ provider: "jira", host: "gitlab" })).toBe("jira-key");
  });
  test("a generic provider on gitlab still closes its own numeric issues", () => {
    expect(linkStyleFor({ provider: "generic", host: "gitlab" })).toBe("gitlab-closes");
  });
  test("an unknown provider on an unknown host only references", () => {
    expect(linkStyleFor({ provider: "youtrack", host: "generic" })).toBe("reference");
  });
});

describe("line rendering", () => {
  test("no ticket yields no line", () => {
    expect(ticketLinkLine(null, "github-closes")).toBeNull();
  });
  test("numeric ids close and are normalized to #N", () => {
    expect(ticketLinkLine(T("#42"), "github-closes")).toBe("Closes #42");
    expect(ticketLinkLine(T("42"), "gitlab-closes")).toBe("Closes #42");
  });
  test("a provider key on a closes-style host degrades to a reference", () => {
    // `Closes AUTH-421` on GitHub closes nothing — claiming otherwise is a lie.
    expect(ticketLinkLine(T("AUTH-421"), "github-closes")).toBe("Refs AUTH-421");
  });
  test("linear keys use magic words plus the url", () => {
    expect(ticketLinkLine(T("ABC-123", "https://linear.app/x"), "linear-magic")).toBe(
      "Closes ABC-123 (https://linear.app/x)",
    );
  });
  test("jira relates, never closes", () => {
    const line = ticketLinkLine(T("PROJ-7", "https://j.example/PROJ-7"), "jira-key");
    expect(line).toBe("Relates to PROJ-7 (https://j.example/PROJ-7)");
    expect(line).not.toContain("Closes");
  });
  test("jira output never contains Closes for any id shape", () => {
    for (const id of ["PROJ-7", "#7", "7"]) {
      expect(ticketLinkLine(T(id), "jira-key")).not.toContain("Closes");
    }
  });
});
