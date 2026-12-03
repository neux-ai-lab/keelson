// Public API of the transport layer: every provider × transport adapter.
export { BaseTransportProvider } from "@/transports/base-provider.ts";
export { LinearCLIAdapter } from "@/transports/linear/cli-adapter.ts";
export { LinearAPIAdapter } from "@/transports/linear/api-adapter.ts";
export { LinearMCPAdapter } from "@/transports/linear/mcp-adapter.ts";
export { JiraCLIAdapter } from "@/transports/jira/cli-adapter.ts";
export { JiraAPIAdapter } from "@/transports/jira/api-adapter.ts";
export { JiraMCPAdapter } from "@/transports/jira/mcp-adapter.ts";
export { GitHubIssuesCLIAdapter } from "@/transports/github-issues/cli-adapter.ts";
export { GitHubIssuesAPIAdapter } from "@/transports/github-issues/api-adapter.ts";
