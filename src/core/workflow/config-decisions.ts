// "Where should this rule live?" — asked whenever a user asks to change how commits
// or PRs/MRs look. A one-off request and a team rule look identical in chat, so the
// human decides whether it applies once, to the project, to every repo, or becomes a
// team rule in the instruction files (which outrank the config file).
import type { Decision, DecisionOption } from "@/core/workflow/decisions.ts";
import { makeDecision } from "@/core/workflow/decisions.ts";
import { shellQuote } from "@/core/shell.ts";

export interface ConfigChange {
  key: string;
  from: unknown;
  to: unknown;
  /** Instruction file that currently sets this key and therefore wins over the file. */
  overriddenBy?: string;
}

export interface ConfigChangeInput {
  /** The raw `key=value` entries, re-emitted verbatim in every option command. */
  sets: string[];
  changes: ConfigChange[];
  /** Instruction file a team rule would go to (the overriding one, else CLAUDE.md/AGENTS.md). */
  instructionFile: string;
  /** What the user asked, in their words, for the question. */
  reason?: string;
}

const show = (value: unknown): string => (value === undefined ? "(unset)" : JSON.stringify(value));

export function decideConfigChange(input: ConfigChangeInput): Decision {
  const flags = input.sets.map((set) => `--config ${shellQuote(set)}`).join(" ");
  const overrides = input.changes.filter((c) => c.overriddenBy);
  const isShadowed = overrides.length > 0;
  const shadowNote = isShadowed
    ? ` — no effect while ${[...new Set(overrides.map((c) => c.overriddenBy))].join(", ")} sets it`
    : "";

  const options: DecisionOption[] = [
    {
      id: "project",
      label: `Save in the project config (.keelson/config.json)${shadowNote}`,
      command: `keelson configure ${flags}`,
      isRecommended: !isShadowed,
    },
    {
      id: "instructions",
      label: `Save as a team rule in ${input.instructionFile} (wins over the config file)`,
      command: `keelson configure --instruction ${shellQuote(input.instructionFile)} ${flags}`,
      isRecommended: isShadowed,
    },
    {
      id: "global",
      label: `Save in the global config (~/.keelson/config.json) for every repo${shadowNote}`,
      command: `keelson configure --global ${flags}`,
    },
    {
      id: "once",
      label: "Only this time — nothing is saved",
      command: "",
      appendFlags: flags,
    },
  ];

  const lead = input.reason ? `"${input.reason}" changes the conventions. ` : "This changes the conventions. ";
  return makeDecision({
    kind: "config-change",
    question: `${lead}Should it apply only this time, or be saved — and where?`,
    detected: input.changes.map((c) =>
      `- ${c.key}: ${show(c.from)} → ${show(c.to)}${c.overriddenBy ? ` (currently set by ${c.overriddenBy})` : ""}`),
    options,
  });
}
