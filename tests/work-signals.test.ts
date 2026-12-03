// The provider query decides whether the right ticket is ever found, so its
// construction is pinned: no flags, no noise, and always capped.
import { describe, test, expect } from "bun:test";
import type { WorkSignals } from "@/core/workflow/work-signals.ts";
import { MAX_QUERY_TOKENS, diffSummaryLines, searchQueryFor } from "@/core/workflow/work-signals.ts";

const S = (over: Partial<WorkSignals> = {}): WorkSignals => ({
  branch: "feat/reset-emails",
  base: "main",
  files: [],
  commits: [],
  ...over,
});

describe("a ticket id in the branch is id-grade evidence", () => {
  test("short-circuits to an exact-id query", () => {
    expect(searchQueryFor(S({ branch: "feat/AUTH-421-api", commits: ["anything at all here"] }))).toBe("AUTH-421");
  });
  test("works for github-style numeric refs", () => {
    expect(searchQueryFor(S({ branch: "fix/42-reset" }))).toBe("#42");
  });
});

describe("query construction from the diff", () => {
  test("commit subjects lead, paths follow", () => {
    const q = searchQueryFor(S({ branch: "work", commits: ["password reset emails"], files: ["src/mailer.ts"] }));
    expect(q.split(" ")[0]).toBe("password");
    expect(q).toContain("mailer");
  });

  test("stopwords, short words, numbers and extensions are dropped", () => {
    const q = searchQueryFor(S({
      branch: "work",
      commits: ["fix: update the 123 ui"],
      files: ["src/index.ts", "tests/spec.ts"],
    }));
    for (const noise of ["fix", "update", "the", "123", "src", "index", "tests", "spec", "ts", "ui"]) {
      expect(q.split(" ")).not.toContain(noise);
    }
  });

  test("the abbreviated SHA from `git log --oneline` is not a search term", () => {
    const q = searchQueryFor(S({ branch: "work", commits: ["10fdd7d add OTP retry to the mailer"] }));
    expect(q.split(" ")).not.toContain("10fdd7d");
    expect(q).toContain("otp");
  });

  test("duplicates collapse", () => {
    const q = searchQueryFor(S({ branch: "work", commits: ["mailer mailer mailer"], files: ["src/mailer.ts"] }));
    expect(q).toBe("mailer");
  });

  test("capped — an over-long query matches nothing in a real provider", () => {
    const q = searchQueryFor(S({
      branch: "work",
      commits: ["alpha bravo charlie delta echo foxtrot golf hotel india juliett"],
    }));
    expect(q.split(" ").length).toBe(MAX_QUERY_TOKENS);
  });

  test("no signals yields an empty query rather than a garbage one", () => {
    expect(searchQueryFor(S({ branch: "work" }))).toBe("");
  });

  test("only commits and files feed the query — there is no passthrough field", () => {
    // The branch.ts bug (`rest.join(" ")` sending `--type feat --dry-run` to the
    // matcher) is structurally impossible here: WorkSignals has no raw-argv field.
    const q = searchQueryFor(S({ branch: "work", files: ["src/mailer.ts"] }));
    expect(q).toBe("mailer");
  });
});

describe("detected evidence", () => {
  test("names the branch, base and counts", () => {
    const lines = diffSummaryLines(S({ files: ["a.ts", "b.ts"], commits: ["c1"] }));
    expect(lines[0]).toBe("- branch: feat/reset-emails");
    expect(lines[1]).toBe("- base: main (2 files, 1 commits)");
    expect(lines).toContain("- commit: c1");
  });
  test("an empty branch reads honestly", () => {
    expect(diffSummaryLines(S({ branch: "" }))[0]).toBe("- branch: (none)");
  });
  test("at most three commits are listed", () => {
    const lines = diffSummaryLines(S({ commits: ["a", "b", "c", "d"] }));
    expect(lines.filter((l) => l.startsWith("- commit:"))).toHaveLength(3);
  });
});
