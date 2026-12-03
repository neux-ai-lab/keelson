// Natural-language → canonical command mapping (§19, §39).
// `gh stack` / `pr stack` NEVER shell out to a native gh subcommand.
//
// Each rule carries the human phrases it is meant to match. Those phrases are what
// the generated harness skills show, and a test asserts every one of them still
// maps to its own command — so the documented table cannot drift from the matcher.

export interface NlRule {
  patterns: RegExp[];
  /** Phrases a user would actually type; also the table rows and the test cases. */
  examples: string[];
  command: string;
}

const RULES: NlRule[] = [
  {
    patterns: [/^(gh|git|pr)\s+stack\b/i, /show\s+(my\s+)?(pr\s+)?stack/i, /what'?s?\s+in\s+(this|the|my)\s+stack/i, /show\s+the\s+current\s+stack/i],
    examples: ["gh stack", "git stack", "pr stack", "show my PR stack", "show my stack", "what's in this stack?", "show the current stack"],
    command: "stack status",
  },
  {
    patterns: [/creat(e|ing)?\s+(a\s+)?(pr\s+)?stack/i, /create\s+a\s+stack\s+for\s+this\s+work/i],
    examples: ["create a PR stack", "create a stack for this work"],
    command: "stack create",
  },
  {
    patterns: [/continue\s+the\s+stack/i, /add\s+this\s+(branch|pr)\s+to\s+the\s+stack/i],
    examples: ["continue the stack", "add this branch to the stack"],
    command: "stack create --add-current",
  },
  { patterns: [/push\s+the\s+stack/i], examples: ["push the stack"], command: "stack push" },
  { patterns: [/\bupdate\s+the\s+stack/i], examples: ["update the stack"], command: "stack update" },
  { patterns: [/\bsync\s+the\s+stack/i], examples: ["sync the stack"], command: "stack sync" },
  { patterns: [/\brebase\s+the\s+stack/i], examples: ["rebase the stack"], command: "stack rebase" },
  {
    patterns: [/what\s+pr\s+comes\s+next/i, /what('s| is)\s+next\s+in\s+(this|the)\s+stack/i, /\bstack\s+next\b/i],
    examples: ["what PR comes next?", "what's next in this stack?", "stack next"],
    command: "stack next",
  },
  {
    patterns: [/\bstack\s+previous\b/i, /previous\s+in\s+(the\s+)?stack/i],
    examples: ["stack previous", "previous in stack"],
    command: "stack previous",
  },
  {
    patterns: [/create\s+a\s+branch\s+for\s+this/i, /create\s+a\s+branch\b/i],
    examples: ["create a branch for this", "create a branch"],
    command: "branch",
  },
  {
    patterns: [/create\s+the\s+pr/i, /\bopen\s+a\s+pr\b/i, /^create\s+pr\b/i],
    examples: ["create the PR", "open a PR", "create pr"],
    command: "pr",
  },
  {
    patterns: [/\bopen\s+an?\s+mr\b/i, /create\s+(the\s+)?mr\b/i],
    examples: ["open an MR", "create the MR"],
    command: "mr",
  },
];

export function mapNaturalLanguage(text: string): string | null {
  const trimmed = text.trim();
  for (const rule of RULES) {
    if (rule.patterns.some((pattern) => pattern.test(trimmed))) return rule.command;
  }
  return null;
}

/** The documented rows, derived from the rules themselves. */
export function mappingRows(): { says: string; run: string }[] {
  return RULES.map((rule) => ({ says: rule.examples.join(" / "), run: `keelson ${rule.command}` }));
}

/** Every documented phrase, paired with the command it must map to. */
export function mappingExamples(): { phrase: string; command: string }[] {
  return RULES.flatMap((rule) => rule.examples.map((phrase) => ({ phrase, command: rule.command })));
}
