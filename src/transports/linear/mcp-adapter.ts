// Linear over harness MCP tools. The harness owns the tool calls, so every method is a
// deliberate wiring point rather than a shell-out — subclassed for other MCP providers.
import type { Capabilities } from "@/core/capabilities.ts";
import { NO_CAPABILITIES } from "@/core/capabilities.ts";
import type { CreateTicketInput, Ticket, UpdateTicketInput } from "@/core/models.ts";
import { BaseTransportProvider } from "@/transports/base-provider.ts";

export class LinearMCPAdapter extends BaseTransportProvider {
  readonly id: string = "linear:mcp";
  readonly transport = "mcp" as const;
  readonly provider: string = "linear";

  /**
   * Nothing until the harness tools are wired: claiming search here made the CLI pick
   * MCP whenever an MCP server was configured, and every ticket lookup then failed.
   * Adapters under-promise; transport selection skips a transport that cannot search.
   */
  override capabilities(): Capabilities {
    return NO_CAPABILITIES;
  }

  private unwired(method: string): never {
    throw new Error(`${this.provider} MCP: wire harness MCP tools to TicketProvider.${method}`);
  }

  async search(_query: string): Promise<Ticket[]> {
    this.unwired("search");
  }

  async get(_id: string): Promise<Ticket | null> {
    this.unwired("get");
  }

  async create(_input: CreateTicketInput): Promise<Ticket> {
    this.unwired("create");
  }

  async update(_id: string, _input: UpdateTicketInput): Promise<Ticket> {
    this.unwired("update");
  }
}
