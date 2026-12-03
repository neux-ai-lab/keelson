// The registry decides whether a real ticket system is reachable. Getting this
// wrong is invisible: an unregistered provider silently falls back to a local
// in-memory store and reports that no ticket exists.
import { describe, test, expect, beforeAll } from "bun:test";
import { getTicketProvider, hasTicketProviderFor } from "@/providers/types.ts";
import { registerTransportProviders } from "@/transports/register.ts";

beforeAll(() => {
  registerTransportProviders();
});

describe("transport-keyed resolution", () => {
  test("github-issues resolves to a different adapter per transport", () => {
    expect(getTicketProvider("github-issues", "cli")?.id).toBe("github-issues:cli");
    expect(getTicketProvider("github-issues", "api")?.id).toBe("github-issues:api");
  });

  test("no MCP adapter exists yet, and that is reported rather than hidden", () => {
    // selectTransport prefers mcp, and a GitHub MCP server is commonly detected —
    // so this is the most likely real-world gap.
    expect(hasTicketProviderFor("github-issues", "mcp")).toBe(false);
    expect(hasTicketProviderFor("github-issues", "cli")).toBe(true);
  });

  test("generic is local tracking by design", () => {
    expect(hasTicketProviderFor("generic")).toBe(true);
    expect(getTicketProvider("generic")?.id).toBe("generic");
  });

  test("an unknown custom id still gets a working local adapter", () => {
    const provider = getTicketProvider("youtrack");
    expect(provider?.id).toBe("youtrack");
    // …but it is not a registered adapter, which callers must be able to tell.
    expect(hasTicketProviderFor("youtrack")).toBe(false);
  });

  test("a non-slug id resolves to nothing", () => {
    expect(getTicketProvider("Not A Provider")).toBeNull();
  });
});

describe("capabilities are honest, not aspirational", () => {
  test("the CLI adapter does not promise updates it cannot perform", () => {
    // `gh issue edit` is unwired and throws; promising it would break the gate
    // that decides whether to offer "create a ticket".
    const caps = getTicketProvider("github-issues", "cli")?.capabilities();
    expect(caps?.canCreateTicket).toBe(true);
    expect(caps?.canUpdateTicket).toBe(false);
  });

  test("the API adapter implements updates, so it promises them", () => {
    const caps = getTicketProvider("github-issues", "api")?.capabilities();
    expect(caps?.canCreateTicket).toBe(true);
    expect(caps?.canUpdateTicket).toBe(true);
  });

  test("a ticket adapter claims nothing about change requests or stacks", () => {
    // Those belong to the git host. A ticket adapter asserting them would mislead
    // any caller that gates on capabilities.
    for (const transport of ["cli", "api"] as const) {
      const caps = getTicketProvider("github-issues", transport)?.capabilities();
      expect(caps?.canCreateChangeRequest).toBe(false);
      expect(caps?.canUpdateChangeRequest).toBe(false);
      expect(caps?.canGetChangeRequests).toBe(false);
      expect(caps?.canDetectStacks).toBe(false);
      expect(caps?.canManageStacks).toBe(false);
      // The CR body carries the ticket reference; there is no link record to write.
      expect(caps?.canLinkChangeRequest).toBe(false);
    }
  });
});

describe("the CLI adapter refuses to invent a ticket id", () => {
  test("a create whose output has no issue number fails instead of using the URL", async () => {
    // A URL as the id would end up in the PR body as `Closes https://…`.
    const adapter = getTicketProvider("github-issues", "cli");
    const failed = await adapter!
      .create({ title: "x" })
      .then(() => null)
      .catch((error: unknown) => error);
    // Either `gh` is absent (shell error) or it returned something unparseable;
    // both must reject rather than resolve with a fabricated id.
    expect(failed).toBeInstanceOf(Error);
  });
});
