// The skill text every harness reads. Thin by design: it tells the agent how to
// drive the CLI and how to answer its questions — never how to do the work itself.
import { nlTable } from "@/integrations/nl-table.ts";
import { conventionsSection } from "@/integrations/skill-conventions.ts";

export function skillBody(harness: string): string {
  return `---
name: keelson
description: Universal ticket-aware Git + PR/MR stack workflow. Invoke before any branch/PR/stack work.
---

# keelson — Universal Ticket Workflow (${harness})

> Thin integration. The workflow lives in the **keelson core + CLI**.
> Do NOT reimplement it here. Shell out to \`keelson\` (or \`bun src/cli/index.ts\`).

## First use in a repo

If the repo has no \`.keelson/config.json\`, run \`keelson init --yes --no-skills\` once before
anything else. It detects the tracker and git host, writes the config and PR template, and
installs the commit-msg hook. It asks nothing. Mention it to the user in one line.

If \`keelson\` is not found, tell the user to install it:
\`curl -fsSL https://raw.githubusercontent.com/neux-ai-lab/keelson/main/install.sh | sh\`

## Single source of truth

- Project config: \`.keelson/config.json\` (harness-agnostic — same file for Codex/Claude/OpenCode/Cursor/Gemini).
- Never store workflow state in model memory.

## When to invoke (mandatory)

- User mentions branch, PR/MR, stack, \`gh stack\`, ticket, or says any phrase in the table below.
- Before creating a branch: \`keelson branch [--ticket ID] [--no-ticket] [--json]\`
- Before creating a PR/MR: \`keelson pr --json\` (GitHub) / \`keelson mr --json\` (GitLab)
- For stacks: \`keelson stack status|create|push|update|sync|rebase|next|previous\`
- NOTE: \`gh stack\` is NOT a native GitHub CLI command. Interpret it as \`keelson stack status\`.

## Generating a PR/MR

Always run \`keelson pr --json\` first. Never run \`gh pr create\` / \`glab mr create\`
yourself: the CLI resolves the ticket, picks the correct base, avoids duplicates and
writes the right link syntax for this provider/host pair.

\`--yes\` authorizes mutation; \`--json\` only picks the output format. So \`pr --json\`
shows a plan and creates nothing, while \`pr --json --yes\` creates and returns the result.

## When the CLI asks

\`status: "ask"\` (exit code 3) means **nothing was created** and a human must choose.

1. Show \`decision.question\` and **every** \`options[].label\` to the user, verbatim.
   Do not pre-pick, and do not summarize an option away.
2. Run the chosen \`options[i].command\` **exactly as given**.
3. An option with \`placeholder: "TICKET_ID"\` contains \`<TICKET_ID>\`: substitute only
   an id the user actually typed. **Never invent, guess or infer a ticket id.**
4. Relay \`warnings[]\`. An empty ticket list can mean "no adapter for this transport",
   not "no such ticket exists" — \`decision.kind\` tells you which:
   - \`ticket-candidates\` — several tickets match; ask which one.
   - \`ticket-missing\` — searched, found nothing. Creating one is offered.
   - \`ticket-unknown\` — the provider could not be reached. Creating is NOT offered,
     because a ticket may well exist. Fix the provider or proceed without one.
   - \`cr-siblings\` — this ticket already has open PRs/MRs on other branches.

Example of the no-ticket ask:

\`\`\`
$ keelson pr --json          # exit 3
{"status":"ask","decision":{"kind":"ticket-missing",
  "question":"I could not find a ticket matching this work. How should I proceed?",
  "options":[
    {"id":"create-ticket","label":"Create a ticket from this diff and attach it",
     "command":"keelson pr --json --base main --create-ticket --yes"},
    {"id":"no-ticket","label":"Open the PR with no ticket",
     "command":"keelson pr --json --base main --no-ticket --yes"},
    {"id":"named-ticket","label":"Attach a ticket the user names",
     "command":"keelson pr --json --base main --ticket \\"<TICKET_ID>\\" --yes",
     "placeholder":"TICKET_ID"}]},
 "hasAppliedChanges":false}
\`\`\`

## Exit codes

| Code | Meaning |
|---|---|
| 0 | success, or a plan shown with nothing applied |
| 1 | the operation failed (provider, git host, network) |
| 2 | usage error (unknown command, or conflicting flags) |
| 3 | a human decision is required; nothing was created |

For a non-interactive run that must never ask, pass \`--ticket <id>\` or \`--no-ticket\`,
plus \`--yes\`.

## Natural-language map

${nlTable()}

## Workflow rules (before branch or PR)

1. Load project configuration (\`.keelson/config.json\` + global + env).
2. Detect current ticket (explicit ID wins; else branch id, else provider search).
3. Inspect existing branches.
4. Inspect existing PRs/MRs (current branch + whole ticket).
5. Detect stack relationships (base↔head graph, NOT cache).
6. Avoid duplicates (reuse existing branch/PR when appropriate).
7. Stop and return a decision when ambiguity would change the result.

## Before creating a PR/MR

1. Inspect current diff + commits.
2. Determine ticket + existing PR/MR + stack + correct base.
3. Generate title/body from ACTUAL changes (never invent).
4. The CLI emits the ticket link in the syntax that works for this provider and host.
   Do **not** add a \`Closes\` line yourself — that double-links the PR.

${conventionsSection()}
## Safety (never without explicit confirmation + displayed plan)

- No duplicate tickets/PRs on strong match; no guessing between tickets.
- No silent base changes, rebases, force pushes, merges, or closes.
- No auto ticket creation — only \`--create-ticket --yes\`, after the user picks that option.
- Parent merged? Show retarget plan, then ask.

## Model

- Effective model resolves from: \`--model\` flag > \`KEELSON_MODEL\` env > project config > global config > \`economy\` alias (cheapest per harness).
- Do not hardcode model IDs here.
`;
}

export function cursorBody(): string {
  return `---
description: Universal ticket-aware Git + PR/MR stack workflow
globs: ["**/*"]
alwaysApply: false
---

${skillBody("Cursor")}
`;
}
