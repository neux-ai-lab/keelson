// Transport adapters (§6). Same TicketProvider interface, different transport underneath.
import type { Capabilities } from "@/core/capabilities.ts";
import { TICKET_READ_CAPABILITIES } from "@/core/capabilities.ts";
import type { ChangeRequest, CreateTicketInput, Ticket, UpdateTicketInput } from "@/core/models.ts";
import type { TransportKind } from "@/core/config/schema.ts";
import type { TicketProvider } from "@/providers/types.ts";

export abstract class BaseTransportProvider implements TicketProvider {
  abstract readonly id: string;
  abstract readonly transport: TransportKind;
  abstract readonly provider: string;

  /**
   * Read-only by default, deliberately: a subclass must opt in to each write it
   * actually implements. Promising a capability that throws is worse than a gap,
   * because callers gate real decisions on this.
   */
  capabilities(): Capabilities {
    return { ...TICKET_READ_CAPABILITIES };
  }

  abstract search(query: string): Promise<Ticket[]>;
  abstract get(id: string): Promise<Ticket | null>;
  abstract create(input: CreateTicketInput): Promise<Ticket>;
  abstract update(id: string, input: UpdateTicketInput): Promise<Ticket>;

  // No ticket system here exposes CR links natively; the CR body carries the
  // reference instead, which is why `canLinkChangeRequest` stays false.
  async getChangeRequests(_id: string): Promise<Pick<ChangeRequest, "id" | "title">[]> {
    return [];
  }

  async linkChangeRequest(_ticketId: string, _cr: ChangeRequest): Promise<void> {
    /* annotated in the PR body by the workflow layer */
  }
}
