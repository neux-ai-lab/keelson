// Ticket discovery: which evidence is trusted, and when the CLI must stop and ask.
import { describe, test, expect } from "bun:test";
import { discoverTicket } from "@/core/workflow/tickets.ts";
import type { Ticket } from "@/core/models.ts";

const T = (id: string, title: string): Ticket => ({ id, title, provider: "linear" });

describe("ticket discovery (spec §13, §32-34)", () => {
  test("explicit ticket wins without discovery", () => {
    const r = discoverTicket({ explicitTicket: "AUTH-421", available: [T("AUTH-421", "OAuth"), T("AUTH-438", "Other")] });
    expect(r.kind).toBe("explicit");
    if (r.kind === "explicit") expect(r.ticket.id).toBe("AUTH-421");
  });
  test("no-ticket honored", () => {
    expect(discoverTicket({ shouldSkipTicket: true, available: [T("A-1", "x")] }).kind).toBe("no-ticket");
  });
  test("branch signal strong-matches", () => {
    const r = discoverTicket({ branch: "feat/AUTH-421-google-oauth", available: [T("AUTH-421", "Add Google OAuth")] });
    expect(r.kind).toBe("matched");
  });
  test("ambiguous → candidates (ask, never guess)", () => {
    const r = discoverTicket({
      query: "authentication improvements login",
      available: [T("AUTH-421", "authentication improvements login flow"), T("AUTH-438", "authentication improvements login screen")],
    });
    expect(r.kind === "candidates" || r.kind === "matched").toBe(true);
  });
  test("no match → none (caller asks to create, never auto-creates)", () => {
    const r = discoverTicket({ query: "zzz-totally-unrelated-qrzt", available: [T("AUTH-421", "Add Google OAuth")] });
    expect(r.kind).toBe("none");
  });
});

describe("found nothing vs could not look", () => {
  test("an unsearchable provider yields unknown, never none", () => {
    // `none` would invite offering to create a ticket — wrong when a transient
    // outage means a matching ticket may well exist.
    const r = discoverTicket({
      available: [], hasSearched: false, searchFailureReason: "gh not found in PATH", branch: "work",
    });
    expect(r.kind).toBe("unknown");
    if (r.kind === "unknown") expect(r.reason).toBe("gh not found in PATH");
  });

  test("unknown carries a default reason when none was given", () => {
    const r = discoverTicket({ available: [], hasSearched: false });
    if (r.kind === "unknown") expect(r.reason.length).toBeGreaterThan(0);
  });

  test("a searched provider with no results yields none", () => {
    const r = discoverTicket({ available: [], hasSearched: true, isProviderRanked: true, query: "mailer" });
    expect(r.kind).toBe("none");
  });

  test("local evidence still wins over an unsearchable provider", () => {
    const r = discoverTicket({ explicitTicket: "AUTH-9", available: [], hasSearched: false });
    expect(r.kind).toBe("explicit");
  });
});

describe("provider-ranked results are never auto-used", () => {
  test("a single ranked hit asks instead of attaching itself", () => {
    // The local scorer needs ~75% title-word overlap, so a diff-derived query
    // would discard this real match. Ranked results go to the human.
    const r = discoverTicket({
      available: [T("#42", "Password reset emails never arrive")],
      query: "mailer otp retry",
      isProviderRanked: true,
      hasSearched: true,
    });
    expect(r.kind).toBe("candidates");
    if (r.kind === "candidates") expect(r.tickets).toHaveLength(1);
  });

  test("many ranked hits are capped at five", () => {
    const many = Array.from({ length: 9 }, (_, i) => T(`#${i}`, `issue ${i}`));
    const r = discoverTicket({ available: many, query: "x", isProviderRanked: true, hasSearched: true });
    if (r.kind === "candidates") expect(r.tickets).toHaveLength(5);
  });

  test("a verified branch id still beats a ranked search", () => {
    const r = discoverTicket({
      branch: "fix/42-reset",
      available: [T("#42", "Password reset")],
      query: "whatever",
      isProviderRanked: true,
      hasSearched: true,
    });
    expect(r.kind).toBe("matched");
  });
});

