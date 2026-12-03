// GitLab host via the `glab` CLI. Branch listing is pure git, so it reuses the GitHub path.
import type { Capabilities } from "@/core/capabilities.ts";
import { FULL_CAPABILITIES } from "@/core/capabilities.ts";
import type { Branch, ChangeRequest, CreateCRInput, UpdateCRInput } from "@/core/models.ts";
import { adaptGitlabMergeRequest } from "@/git/adapters.ts";
import { GitHubProvider } from "@/git/github-provider.ts";
import {
  gitlabCreatedMergeRequestSchema,
  gitlabMergeRequestSchema,
  parsePayload,
  parsePayloadList,
} from "@/git/schemas.ts";
import { sh, shellQuote } from "@/core/shell.ts";
import type { GitProvider, ListCROptions } from "@/git/types.ts";

export class GitLabProvider implements GitProvider {
  readonly host = "gitlab";

  crNoun(): string {
    return "Merge Request";
  }

  crShort(): string {
    return "MR";
  }

  capabilities(): Capabilities {
    return { ...FULL_CAPABILITIES };
  }

  async listBranches(cwd: string): Promise<Branch[]> {
    return new GitHubProvider().listBranches(cwd);
  }

  async listChangeRequests(cwd: string, options: ListCROptions = {}): Promise<ChangeRequest[]> {
    const state = options.isIncludingMerged ? "--all " : "";
    let raw = "";
    try {
      raw = sh(`glab mr list ${state}--output json 2>/dev/null`, { cwd });
    } catch {
      return [];
    }
    return parsePayloadList(gitlabMergeRequestSchema, raw).map(adaptGitlabMergeRequest);
  }

  async getChangeRequest(cwd: string, id: string): Promise<ChangeRequest | null> {
    const iid = id.replace("!", "");
    try {
      const raw = sh(`glab mr view ${shellQuote(iid)} --output json 2>/dev/null`, { cwd });
      const payload = parsePayload(gitlabMergeRequestSchema, raw);
      return payload ? adaptGitlabMergeRequest(payload) : null;
    } catch {
      return null;
    }
  }

  async createChangeRequest(cwd: string, input: CreateCRInput): Promise<ChangeRequest> {
    // Used verbatim — core composes the ticket link (see `ticketLinkLine`).
    const description = input.body ?? "";
    const raw = sh(
      `glab mr create --source-branch ${shellQuote(input.head)} --target-branch ${shellQuote(input.base)} --title ${shellQuote(input.title)} --description ${shellQuote(description)} ${input.isDraft ? "--draft" : ""} --output json 2>/dev/null`,
      { cwd },
    );
    const created = parsePayload(gitlabCreatedMergeRequestSchema, raw);
    if (!created) throw new Error(`glab mr create returned no MR payload: ${raw.trim() || "(empty output)"}`);
    return {
      id: `!${created.iid}`,
      number: created.iid,
      title: input.title,
      head: input.head,
      base: input.base,
      state: input.isDraft ? "draft" : "open",
      ticketIds: input.ticketId ? [input.ticketId] : [],
      url: created.web_url,
      host: "gitlab",
      isDraft: input.isDraft,
      body: description,
    };
  }

  async updateChangeRequest(cwd: string, id: string, input: UpdateCRInput): Promise<ChangeRequest> {
    const iid = id.replace("!", "");
    const args = [
      input.title ? `--title ${shellQuote(input.title)}` : "",
      input.base ? `--target-branch ${shellQuote(input.base)}` : "",
      input.body !== undefined ? `--description ${shellQuote(input.body)}` : "",
    ].filter(Boolean);
    if (args.length > 0) sh(`glab mr update ${shellQuote(iid)} ${args.join(" ")} 2>/dev/null`, { cwd });
    const updated = await this.getChangeRequest(cwd, id);
    if (!updated) throw new Error(`Merge Request ${id} could not be read back after update`);
    return updated;
  }
}
