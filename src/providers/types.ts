// Provider-neutral interfaces (§41). Adapters implement these; core only depends on them.
import type { Capabilities } from "@/core/capabilities.ts";
import type { TransportKind } from "@/core/config/schema.ts";
import type { ChangeRequest, CreateTicketInput, Ticket, UpdateTicketInput } from "@/core/models.ts";

export interface TicketProvider {
  readonly id: string;
  capabilities(): Capabilities;
  search(query: string): Promise<Ticket[]>;
  get(id: string): Promise<Ticket | null>;
  create(input: CreateTicketInput): Promise<Ticket>;
  update(id: string, input: UpdateTicketInput): Promise<Ticket>;
  getChangeRequests(id: string): Promise<Pick<ChangeRequest, "id" | "title">[]>;
  linkChangeRequest(ticketId: string, cr: ChangeRequest): Promise<void>;
}

export class InMemoryTicketProvider implements TicketProvider {
  readonly id: string;
  private tickets: Ticket[];
  private links = new Map<string, string[]>();
  constructor(id: string, tickets: Ticket[] = []) {
    this.id = id;
    this.tickets = [...tickets];
  }
  capabilities(): Capabilities {
    return {
      canFindTickets: true, canGetTicket: true, canCreateTicket: true, canUpdateTicket: true,
      canGetChangeRequests: true, canCreateChangeRequest: false, canUpdateChangeRequest: false,
      canLinkChangeRequest: true, canDetectStacks: false, canManageStacks: false,
    };
  }
  async search(query: string): Promise<Ticket[]> {
    const q = query.toLowerCase();
    return this.tickets.filter((t) => t.id.toLowerCase().includes(q) || t.title.toLowerCase().includes(q));
  }
  async get(id: string): Promise<Ticket | null> {
    return this.tickets.find((t) => t.id.toLowerCase() === id.toLowerCase()) ?? null;
  }
  async create(input: CreateTicketInput): Promise<Ticket> {
    const t: Ticket = { id: `T-${this.tickets.length + 1}`, title: input.title, body: input.body, provider: this.id };
    this.tickets.push(t);
    return t;
  }
  async update(id: string, input: UpdateTicketInput): Promise<Ticket> {
    const t = await this.get(id);
    if (!t) throw new Error(`ticket not found: ${id}`);
    if (input.title !== undefined) t.title = input.title;
    if (input.body !== undefined) t.body = input.body;
    if (input.status !== undefined) t.status = input.status;
    return t;
  }
  async getChangeRequests(id: string): Promise<Pick<ChangeRequest, "id" | "title">[]> {
    void id;
    return [];
  }
  async linkChangeRequest(ticketId: string, cr: ChangeRequest): Promise<void> {
    const arr = this.links.get(ticketId) ?? [];
    arr.push(cr.id);
    this.links.set(ticketId, arr);
  }
}

// Registry — new providers register here without touching core. Keys are either
// `<provider>` or `<provider>:<transport>`, so the same ticket system can be reached
// over MCP, a CLI or an API without the caller knowing which adapter exists.
const registry = new Map<string, () => TicketProvider>();

const SLUG_ID = /^[a-z0-9][a-z0-9-]*$/;

export function registerTicketProvider(id: string, factory: () => TicketProvider): void {
  registry.set(id, factory);
}

function registeredFactory(id: string, transport?: TransportKind): (() => TicketProvider) | null {
  if (transport) {
    const forTransport = registry.get(`${id}:${transport}`);
    if (forTransport) return forTransport;
  }
  return registry.get(id) ?? null;
}

/**
 * True when a real adapter is registered. Callers use this to tell the user
 * "no adapter for this transport" instead of silently searching an empty local
 * store and reporting that no ticket exists.
 */
export function hasTicketProviderFor(id: string, transport?: TransportKind): boolean {
  return registeredFactory(id, transport) !== null;
}

export function getTicketProvider(id: string, transport?: TransportKind): TicketProvider | null {
  const factory = registeredFactory(id, transport);
  if (factory) return factory();
  // Unknown/custom ids (config `customProviders`) fall back to local tracking
  // so ticket find/create keeps working; wire a dedicated adapter later.
  if (id && SLUG_ID.test(id)) return new InMemoryTicketProvider(id);
  return null;
}

export function listProviders(custom?: Record<string, { displayName?: string }>): { id: string; displayName: string; isBuiltin: boolean }[] {
  const known: Record<string, string> = {
    linear: "Linear",
    jira: "Jira",
    "github-issues": "GitHub Issues",
    generic: "Generic",
  };
  const out = Object.entries(known).map(([id, displayName]) => ({ id, displayName, isBuiltin: true }));
  for (const [id, def] of Object.entries(custom ?? {})) {
    if (!known[id]) out.push({ id, displayName: def.displayName ?? id, isBuiltin: false });
  }
  return out;
}

// `generic` is local-only tracking by definition. Real ticket systems are registered
// by the transports layer (see `src/transports/register.ts`) so this file never has
// to import a concrete adapter.
registerTicketProvider("generic", () => new InMemoryTicketProvider("generic"));
