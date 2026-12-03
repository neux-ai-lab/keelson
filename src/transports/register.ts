// Wiring: binds concrete adapters to provider ids, keyed by transport.
//
// It lives in the transports layer, not in `providers/`, so the dependency
// direction stays `cli → transports → providers` and the interface layer never
// imports an adapter (ARCHITECTURE.md: core never imports adapters concretely).
import { registerTicketProvider } from "@/providers/types.ts";
import { GitHubIssuesAPIAdapter } from "@/transports/github-issues/api-adapter.ts";
import { GitHubIssuesCLIAdapter } from "@/transports/github-issues/cli-adapter.ts";

/** Idempotent: re-registering the same key simply replaces the factory. */
export function registerTransportProviders(): void {
  registerTicketProvider("github-issues:cli", () => new GitHubIssuesCLIAdapter());
  registerTicketProvider("github-issues:api", () => new GitHubIssuesAPIAdapter());
  // Linear and Jira follow with the identical two lines once verified against a
  // real workspace; the adapters already exist under `src/transports/`.
}
