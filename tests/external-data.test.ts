// The Zod boundary: malformed external payloads must be rejected, never half-typed.
import { describe, test, expect } from "bun:test";
import { parseProjectConfig, isProviderFamily, isTransportKind } from "@/core/config/schema.ts";
import { adaptGithubPullRequest, adaptGitlabMergeRequest, parseState } from "@/git/adapters.ts";
import { githubPullRequestSchema, gitlabMergeRequestSchema, parsePayload, parsePayloadList } from "@/git/schemas.ts";
import { githubIssueListSchema, parseJson, parseValue, jiraSearchResponseSchema } from "@/transports/schemas.ts";

describe("config parsing (spec §8, §9)", () => {
  test("rejects a non-object and reports why", () => {
    const { config, errors } = parseProjectConfig("not-a-config");
    expect(config).toBeNull();
    expect(errors.length).toBeGreaterThan(0);
  });
  test("accepts a valid config and returns it typed", () => {
    const { config } = parseProjectConfig({ version: 1, provider: "linear", transport: "mcp" });
    expect(config?.transport).toBe("mcp");
  });
  test("rejects an unknown transport instead of coercing it", () => {
    expect(parseProjectConfig({ version: 1, transport: "pigeon" }).config).toBeNull();
  });
  test("string guards narrow env/flag input", () => {
    expect(isTransportKind("cli")).toBe(true);
    expect(isTransportKind("pigeon")).toBe(false);
    expect(isProviderFamily("jira")).toBe(true);
    expect(isProviderFamily("trello")).toBe(false);
  });
});

describe("git host payloads", () => {
  test("a malformed PR payload yields null, not a broken ChangeRequest", () => {
    expect(parsePayload(githubPullRequestSchema, "{]")).toBeNull();
    expect(parsePayload(githubPullRequestSchema, '{"number":"not-a-number"}')).toBeNull();
  });
  test("a list drops only the entries that do not match", () => {
    const raw = JSON.stringify([
      { number: 1, title: "ok", headRefName: "a", baseRefName: "main", state: "OPEN" },
      { number: "bad" },
    ]);
    const parsed = parsePayloadList(githubPullRequestSchema, raw);
    expect(parsed).toHaveLength(1);
    expect(adaptGithubPullRequest(parsed[0]!).id).toBe("#1");
  });
  test("GitLab MR maps to the domain shape with an MR id", () => {
    const payload = parsePayload(
      gitlabMergeRequestSchema,
      JSON.stringify({ iid: 7, title: "AUTH-421 api", source_branch: "feat/api", target_branch: "main", state: "opened", draft: true }),
    );
    const cr = adaptGitlabMergeRequest(payload!);
    expect(cr.id).toBe("!7");
    expect(cr.state).toBe("draft");
    expect(cr.ticketIds).toContain("AUTH-421");
  });
  test("parseState prefers merged/closed over draft", () => {
    expect(parseState("MERGED", true)).toBe("merged");
    expect(parseState("CLOSED")).toBe("closed");
    expect(parseState("opened", true)).toBe("draft");
    expect(parseState("opened")).toBe("open");
  });
});

describe("ticket system payloads", () => {
  test("gh issue list output parses, garbage does not", () => {
    expect(parseJson(githubIssueListSchema, '[{"number":5,"title":"x"}]')).toHaveLength(1);
    expect(parseJson(githubIssueListSchema, "nope")).toBeNull();
  });
  test("a Jira search response missing fields is rejected", () => {
    expect(parseValue(jiraSearchResponseSchema, { issues: [{ key: "A-1" }] })).toBeNull();
    expect(parseValue(jiraSearchResponseSchema, { issues: [{ key: "A-1", fields: { summary: "s" } }] })).not.toBeNull();
  });
});
