// GitHub host via the `gh` CLI.
import type { Capabilities } from "@/core/capabilities.ts";
import { FULL_CAPABILITIES } from "@/core/capabilities.ts";
import type { Branch, ChangeRequest, CreateCRInput, UpdateCRInput } from "@/core/models.ts";
import { adaptGithubPullRequest } from "@/git/adapters.ts";
import { githubPullRequestSchema, parsePayload, parsePayloadList } from "@/git/schemas.ts";
import { sh, shellQuote } from "@/core/shell.ts";
import type { GitProvider, ListCROptions } from "@/git/types.ts";

const PR_JSON_FIELDS = "number,title,headRefName,baseRefName,state,isDraft,url,body";

export class GitHubProvider implements GitProvider {
  readonly host: string = "github";

  crNoun(): string {
    return "Pull Request";
  }

  crShort(): string {
    return "PR";
  }

  capabilities(): Capabilities {
    return { ...FULL_CAPABILITIES };
  }

  async listBranches(cwd: string): Promise<Branch[]> {
    let currentBranch = "";
    try {
      currentBranch = sh("git rev-parse --abbrev-ref HEAD 2>/dev/null", { cwd }).trim();
    } catch {
      /* detached HEAD or not a repo — no branch is current */
    }
    let raw = "";
    try {
      raw = sh("git branch --format='%(refname:short)' 2>/dev/null", { cwd });
    } catch {
      return [];
    }
    return raw
      .split("\n")
      .map((line) => line.trim().replace(/^'/, "").replace(/'$/, ""))
      .filter(Boolean)
      .map((name) => ({ name, isCurrent: name === currentBranch }));
  }

  async listChangeRequests(cwd: string, options: ListCROptions = {}): Promise<ChangeRequest[]> {
    const state = options.isIncludingMerged ? "--state all " : "";
    let raw = "";
    try {
      raw = sh(`gh pr list ${state}--json ${PR_JSON_FIELDS} --limit 100 2>/dev/null`, { cwd });
    } catch {
      return [];
    }
    return parsePayloadList(githubPullRequestSchema, raw).map(adaptGithubPullRequest);
  }

  async getChangeRequest(cwd: string, id: string): Promise<ChangeRequest | null> {
    const number = id.replace("#", "");
    try {
      const raw = sh(`gh pr view ${shellQuote(number)} --json ${PR_JSON_FIELDS} 2>/dev/null`, { cwd });
      const payload = parsePayload(githubPullRequestSchema, raw);
      return payload ? adaptGithubPullRequest(payload) : null;
    } catch {
      return null;
    }
  }

  async createChangeRequest(cwd: string, input: CreateCRInput): Promise<ChangeRequest> {
    // `input.body` is used verbatim: the ticket link is composed by core (see
    // `ticketLinkLine`), because only core knows the provider/host pair.
    const body = input.body ?? "";
    const raw = sh(
      `gh pr create --head ${shellQuote(input.head)} --base ${shellQuote(input.base)} --title ${shellQuote(input.title)} --body ${shellQuote(body)} ${input.isDraft ? "--draft" : ""} 2>/dev/null`,
      { cwd },
    );
    // `gh pr create` prints the PR URL, not JSON — the number is only recoverable from it.
    const number = Number(raw.match(/\/pull\/(\d+)/)?.[1] ?? 0);
    if (!number) throw new Error(`gh pr create returned no PR URL: ${raw.trim() || "(empty output)"}`);
    return {
      id: `#${number}`,
      number,
      title: input.title,
      head: input.head,
      base: input.base,
      state: input.isDraft ? "draft" : "open",
      ticketIds: input.ticketId ? [input.ticketId] : [],
      url: raw.trim() || undefined,
      host: this.host,
      isDraft: input.isDraft,
      body,
    };
  }

  async updateChangeRequest(cwd: string, id: string, input: UpdateCRInput): Promise<ChangeRequest> {
    const number = id.replace("#", "");
    const args = [
      input.title ? `--title ${shellQuote(input.title)}` : "",
      input.base ? `--base ${shellQuote(input.base)}` : "",
      input.body !== undefined ? `--body ${shellQuote(input.body)}` : "",
    ]
      .filter(Boolean)
      .join(" ");
    // With no flags `gh pr edit` goes interactive and hangs until the timeout.
    if (args) sh(`gh pr edit ${shellQuote(number)} ${args} 2>/dev/null`, { cwd });
    const updated = await this.getChangeRequest(cwd, id);
    if (!updated) throw new Error(`Pull Request ${id} could not be read back after update`);
    return updated;
  }
}
