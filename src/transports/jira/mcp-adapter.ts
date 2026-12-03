// Jira over harness MCP tools — identical wiring points to Linear's MCP adapter.
import { LinearMCPAdapter } from "@/transports/linear/mcp-adapter.ts";

export class JiraMCPAdapter extends LinearMCPAdapter {
  override readonly id: string = "jira:mcp";
  override readonly provider: string = "jira";
}
