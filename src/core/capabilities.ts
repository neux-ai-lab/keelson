// Capability maps (§37). Workflows adapt when capabilities are missing.
// Flags carry a `can` prefix so a capability is never confused with the
// provider method of the same name (see `TicketProvider`).

export interface Capabilities {
  canFindTickets: boolean;
  canGetTicket: boolean;
  canCreateTicket: boolean;
  canUpdateTicket: boolean;
  canGetChangeRequests: boolean;
  canCreateChangeRequest: boolean;
  canUpdateChangeRequest: boolean;
  canLinkChangeRequest: boolean;
  canDetectStacks: boolean;
  canManageStacks: boolean;
}

/** An adapter that cannot do anything yet (an unwired transport). */
export const NO_CAPABILITIES: Capabilities = {
  canFindTickets: false,
  canGetTicket: false,
  canCreateTicket: false,
  canUpdateTicket: false,
  canGetChangeRequests: false,
  canCreateChangeRequest: false,
  canUpdateChangeRequest: false,
  canLinkChangeRequest: false,
  canDetectStacks: false,
  canManageStacks: false,
};

export const FULL_CAPABILITIES: Capabilities = {
  canFindTickets: true,
  canGetTicket: true,
  canCreateTicket: true,
  canUpdateTicket: true,
  canGetChangeRequests: true,
  canCreateChangeRequest: true,
  canUpdateChangeRequest: true,
  canLinkChangeRequest: true,
  canDetectStacks: true,
  canManageStacks: true,
};

export const READ_ONLY_CAPABILITIES: Capabilities = {
  canFindTickets: true,
  canGetTicket: true,
  canCreateTicket: false,
  canUpdateTicket: false,
  canGetChangeRequests: true,
  canCreateChangeRequest: false,
  canUpdateChangeRequest: false,
  canLinkChangeRequest: false,
  canDetectStacks: true,
  canManageStacks: false,
};

/**
 * A ticket provider that can only read tickets. Change requests and stacks belong
 * to the git host, not to the ticket system, so those flags are false here — a
 * ticket adapter claiming them would mislead every caller that gates on them.
 */
export const TICKET_READ_CAPABILITIES: Capabilities = {
  canFindTickets: true,
  canGetTicket: true,
  canCreateTicket: false,
  canUpdateTicket: false,
  canGetChangeRequests: false,
  canCreateChangeRequest: false,
  canUpdateChangeRequest: false,
  canLinkChangeRequest: false,
  canDetectStacks: false,
  canManageStacks: false,
};

export const CAPABILITY_LABELS: Record<keyof Capabilities, string> = {
  canFindTickets: "Find tickets",
  canGetTicket: "Get ticket",
  canCreateTicket: "Create ticket",
  canUpdateTicket: "Update ticket",
  canGetChangeRequests: "Get change requests",
  canCreateChangeRequest: "Create change request",
  canUpdateChangeRequest: "Update change request",
  canLinkChangeRequest: "Link change request",
  canDetectStacks: "Detect stacks",
  canManageStacks: "Manage stacks",
};

export function mergeCapabilities(...sets: Partial<Capabilities>[]): Capabilities {
  const out: Capabilities = { ...READ_ONLY_CAPABILITIES };
  for (const s of sets) Object.assign(out, s);
  return out;
}

export function missingCapabilities(caps: Capabilities): (keyof Capabilities)[] {
  return (Object.keys(caps) as (keyof Capabilities)[]).filter((k) => !caps[k]);
}
