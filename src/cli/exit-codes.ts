// Exit codes are part of the agent contract: harnesses branch on status alone.
export const EXIT_OK = 0;
/** The operation failed (provider, git host, or network). */
export const EXIT_FAILED = 1;
/** Usage error: unknown command, or conflicting flags. */
export const EXIT_USAGE = 2;
/**
 * A human decision is required and nothing was created. Distinct from 0 so an
 * ask is unmissable, and from 2 because the invocation itself was valid.
 */
export const EXIT_ASK = 3;
