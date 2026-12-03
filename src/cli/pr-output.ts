// One output shape for `pr`/`mr`, in JSON or prose.
//
// `--yes` authorizes mutation; `--json` only chooses the format. They are separate
// axes so an agent can re-invoke a decision option and still receive the result.
import type { GlobalFlags } from "@/cli/args.ts";
import { out, outJson } from "@/cli/args.ts";
import { EXIT_OK } from "@/cli/exit-codes.ts";
import type { ChangeRequest, Ticket } from "@/core/models.ts";
import type { CRPlan } from "@/core/workflow/change-requests.ts";
import type { Decision } from "@/core/workflow/decisions.ts";

export type CommandStatus = "plan" | "created" | "reuse" | "ask" | "error";

/** Where the attached ticket came from — agents use this to explain themselves. */
export type TicketSource = "explicit" | "matched" | "branch" | "created" | "none";

export interface CommandOutcome {
  status: CommandStatus;
  command: string;
  ticket: Ticket | null;
  ticketSource: TicketSource;
  isTicketVerified: boolean;
  plan: CRPlan | null;
  decision: Decision | null;
  changeRequest: ChangeRequest | null;
  ticketCreated: Ticket | null;
  warnings: string[];
  exitCode: number;
}

export function makeOutcome(over: Partial<CommandOutcome> & { command: string; status: CommandStatus }): CommandOutcome {
  return {
    ticket: null,
    ticketSource: "none",
    isTicketVerified: true,
    plan: null,
    decision: null,
    changeRequest: null,
    ticketCreated: null,
    warnings: [],
    exitCode: EXIT_OK,
    ...over,
  };
}

export function emitOutcome(globals: GlobalFlags, outcome: CommandOutcome, prose: string[]): void {
  if (outcome.exitCode !== EXIT_OK) process.exitCode = outcome.exitCode;
  if (globals.isJson) {
    outJson(outcome);
    return;
  }
  for (const warning of outcome.warnings) out(globals, `! ${warning}`);
  if (prose.length > 0) out(globals, prose.join("\n"));
}
