// A drafted ticket must contain nothing the diff did not say. These tests are the
// anti-hallucination guard: every token of the output is traced back to the input.
import { describe, test, expect } from "bun:test";
import type { WorkSignals } from "@/core/workflow/work-signals.ts";
import { draftTicketFromWork, draftTitleFromWork } from "@/core/workflow/ticket-drafts.ts";

const S = (over: Partial<WorkSignals> = {}): WorkSignals => ({
  branch: "feat/reset",
  base: "main",
  files: [],
  commits: [],
  ...over,
});

describe("title", () => {
  test("is the first commit subject, verbatim", () => {
    expect(draftTitleFromWork(S({ commits: ["password reset emails never arrive"] })))
      .toBe("password reset emails never arrive");
  });
  test("drops the abbreviated SHA that `git log --oneline` prefixes", () => {
    expect(draftTitleFromWork(S({ commits: ["10fdd7d add OTP retry to the mailer"] })))
      .toBe("add OTP retry to the mailer");
  });
  test("strips only a conventional-commit prefix", () => {
    expect(draftTitleFromWork(S({ commits: ["feat(auth): add OTP retry"] }))).toBe("add OTP retry");
    expect(draftTitleFromWork(S({ commits: ["fix!: broken link"] }))).toBe("broken link");
  });
  test("a prefix-only subject does not yield an empty title", () => {
    expect(draftTitleFromWork(S({ commits: ["chore:"], files: ["src/a.ts"] }))).toBe("Update src");
  });
  test("falls back to top-level dirs, then to Update", () => {
    expect(draftTitleFromWork(S({ files: ["src/a.ts", "docs/b.md"] }))).toBe("Update src, docs");
    expect(draftTitleFromWork(S())).toBe("Update");
  });
});

describe("body is fully traceable to the signals", () => {
  test("every non-boilerplate word appears in the input", () => {
    const signals = S({ commits: ["add OTP retry"], files: ["src/auth/otp.ts"] });
    const { title, body } = draftTicketFromWork(signals);
    const inputText = [signals.branch, signals.base, ...signals.commits, ...signals.files].join(" ").toLowerCase();
    const boilerplate = new Set([
      "detected", "from", "the", "working", "diff", "branch", "base", "commits", "changed", "and", "more",
    ]);
    const words = `${title} ${body}`
      .toLowerCase()
      .split(/[^a-z0-9/._-]+/)
      // Keep dots inside paths (`otp.ts`) but drop trailing sentence punctuation.
      .map((w) => w.replace(/^[._-]+|[._-]+$/g, ""))
      .filter((w) => w.length > 2 && !boilerplate.has(w));
    for (const word of words) expect(inputText).toContain(word);
  });

  test("records branch, base, commits and changed files", () => {
    const { body } = draftTicketFromWork(S({ commits: ["c1"], files: ["src/a.ts"] }));
    expect(body).toContain("Branch: feat/reset");
    expect(body).toContain("Base: main");
    expect(body).toContain("- c1");
    expect(body).toContain("- src/a.ts");
  });

  test("admits when nothing was detected instead of inventing scope", () => {
    const { body } = draftTicketFromWork(S());
    expect(body).toContain("No commits or changed files were detected.");
  });

  test("long file lists are truncated with an honest count", () => {
    const files = Array.from({ length: 25 }, (_, i) => `src/f${i}.ts`);
    const { body } = draftTicketFromWork(S({ files }));
    expect(body).toContain("…and 5 more");
  });
});
