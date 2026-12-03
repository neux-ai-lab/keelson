// The one shape every "I need a human to choose" answer takes (§15, §34).
//
// Agents drive this CLI, and an agent cannot answer an interactive prompt. So a
// question is returned as data: each option carries the exact command that enacts
// it, and the agent re-invokes that command after the human picks. Core builds the
// envelope; the CLI only renders it (as JSON, or as prose via `renderDecision`).
import { shellQuote } from "@/core/shell.ts";

export type DecisionKind =
  | "ticket-candidates"
  | "ticket-missing"
  | "ticket-unknown"
  | "cr-siblings"
  | "branch-candidates"
  | "config-change";

/** A placeholder the agent must fill from human input — never from inference. */
export type DecisionPlaceholder = "TICKET_ID" | "BRANCH";

export interface DecisionOption {
  /** Stable across runs, e.g. `ticket:AUTH-421`, `create-ticket`, `no-ticket`. */
  id: string;
  label: string;
  /** Exact re-invocation, already quoted and ready to execute. */
  command: string;
  placeholder?: DecisionPlaceholder;
  isRecommended?: boolean;
  /**
   * Set when choosing this option means adding flags to the command you were about
   * to run, not running something now. `command` is empty in that case.
   */
  appendFlags?: string;
}

export interface Decision {
  kind: DecisionKind;
  /** One sentence, addressed to the human. */
  question: string;
  /** Evidence lines (branch, base, counts, provider note) that make the ask answerable. */
  detected: string[];
  options: DecisionOption[];
  /** Always false. Stated explicitly so an agent can relay it verbatim. */
  readonly hasAppliedChanges: false;
}

/** Context a builder needs to compose option commands without ever seeing argv. */
export interface DecisionContext {
  /**
   * Opaque re-invocation prefix, e.g. `keelson pr --json`. Deliberately
   * excludes `--base`: an option that retargets the base (stacking on a sibling)
   * must be able to set it, and `flag()` returns the FIRST match, so a duplicated
   * `--base` would silently ignore the option's value.
   */
  baseCommand: string;
  /** Resolved base branch, appended by builders that keep the current target. */
  base: string;
  detected: string[];
  /** "PR" on GitHub, "MR" on GitLab — decisions must use the host's noun. */
  crShort: string;
}

/**
 * Quotes a branch name for an option command. Git allows `$`, `;`, `&`, `(` and
 * friends in branch names, and the command is documented as ready to execute.
 */
export function quoteArg(value: string): string {
  return /^[A-Za-z0-9_.\-/:@+,=]+$/.test(value) ? value : shellQuote(value);
}

/** The re-invocation for an option that keeps the current base. */
export function commandWithBase(c: DecisionContext, suffix: string): string {
  return `${c.baseCommand} --base ${quoteArg(c.base)} ${suffix}`.trim();
}

export function makeDecision(opts: {
  kind: DecisionKind;
  question: string;
  detected: string[];
  options: DecisionOption[];
}): Decision {
  return { ...opts, hasAppliedChanges: false };
}

export function optionById(decision: Decision, id: string): DecisionOption | null {
  return decision.options.find((o) => o.id === id) ?? null;
}

export function renderDecision(decision: Decision): string {
  const lines = [decision.question, ""];
  if (decision.detected.length > 0) {
    lines.push("Detected:", ...decision.detected, "");
  }
  lines.push("Options:");
  decision.options.forEach((option, index) => {
    lines.push(`${index + 1}. ${option.label}${option.isRecommended ? " (recommended)" : ""}`);
    lines.push(option.appendFlags ? `   add to your next command: ${option.appendFlags}` : `   ${option.command}`);
  });
  lines.push("", "Nothing has been created.");
  return lines.join("\n");
}
