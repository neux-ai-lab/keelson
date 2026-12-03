// Public API of the git layer: the host registry plus the contract and helpers callers need.
import { GenericGitProvider } from "@/git/generic-provider.ts";
import { GitHubProvider } from "@/git/github-provider.ts";
import { GitLabProvider } from "@/git/gitlab-provider.ts";
import type { GitProvider } from "@/git/types.ts";

export type { GitProvider } from "@/git/types.ts";
export { extractTickets } from "@/git/extract-tickets.ts";
export { GitHubProvider } from "@/git/github-provider.ts";
export { GitLabProvider } from "@/git/gitlab-provider.ts";
export { GenericGitProvider } from "@/git/generic-provider.ts";

export function gitProviderFor(host: string): GitProvider {
  if (host === "gitlab") return new GitLabProvider();
  if (host === "generic") return new GenericGitProvider();
  return new GitHubProvider();
}
