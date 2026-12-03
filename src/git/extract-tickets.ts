// Ticket references embedded in CR titles/bodies (§2).

/** Matches provider keys like AUTH-421; GitHub issue refs need a closing keyword. */
const TICKET_KEY_PATTERN = /\b([A-Z]{2,10}-\d+)\b/g;
const GITHUB_REF_PATTERN = /(?:closes|fixes|refs?)\s+#(\d+)/gi;

export function extractTickets(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(TICKET_KEY_PATTERN)) {
    if (match[1]) found.add(match[1]);
  }
  for (const match of text.matchAll(GITHUB_REF_PATTERN)) {
    if (match[1]) found.add(`#${match[1]}`);
  }
  return [...found];
}
