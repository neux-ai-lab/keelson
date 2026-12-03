// Host payload → domain `ChangeRequest`. Feature-specific remapping lives here so the
// providers stay thin shell-out wrappers (see the `architecture` skill's adapter layer).
import type { ChangeRequest, CRState } from "@/core/models.ts";
import { extractTickets } from "@/git/extract-tickets.ts";
import type { GithubPullRequestPayload, GitlabMergeRequestPayload } from "@/git/schemas.ts";

export function parseState(state: string, isDraft?: boolean): CRState {
  const upper = state.toUpperCase();
  if (upper.includes("MERGED")) return "merged";
  if (upper.includes("CLOSED")) return "closed";
  if (isDraft || upper.includes("DRAFT")) return "draft";
  return "open";
}

export function adaptGithubPullRequest(payload: GithubPullRequestPayload): ChangeRequest {
  return {
    id: `#${payload.number}`,
    number: payload.number,
    title: payload.title,
    head: payload.headRefName,
    base: payload.baseRefName,
    // parseState checks merged/closed before draft: a closed draft PR keeps isDraft=true.
    state: parseState(payload.state, payload.isDraft),
    ticketIds: extractTickets(`${payload.title}\n${payload.body}`),
    url: payload.url,
    host: "github",
    isDraft: payload.isDraft,
    body: payload.body,
  };
}

export function adaptGitlabMergeRequest(payload: GitlabMergeRequestPayload): ChangeRequest {
  return {
    id: `!${payload.iid}`,
    number: payload.iid,
    title: payload.title,
    head: payload.source_branch,
    base: payload.target_branch,
    state: parseState(payload.state, payload.draft),
    ticketIds: extractTickets(`${payload.title}\n${payload.description}`),
    url: payload.web_url,
    host: "gitlab",
    isDraft: payload.draft,
    body: payload.description,
  };
}
