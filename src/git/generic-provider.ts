// Fallback host: same `gh`-shaped behaviour, reported under a neutral name.
import { GitHubProvider } from "@/git/github-provider.ts";

export class GenericGitProvider extends GitHubProvider {
  override readonly host = "generic";
}
