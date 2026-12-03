#!/usr/bin/env bun
// keelson — universal ticket-aware Git + PR-stack workflow for AI coding agents.
import { parseGlobal, out } from "./args.ts";
import { cmdInit } from "./commands/init.ts";
import { cmdDoctor } from "./commands/doctor.ts";
import { cmdDetect } from "./commands/detect.ts";
import { cmdConfigure } from "./commands/configure.ts";
import { cmdStatus } from "./commands/status.ts";
import { cmdTicket } from "./commands/ticket.ts";
import { cmdBranch } from "./commands/branch.ts";
import { cmdCommit } from "./commands/commit.ts";
import { cmdInstall, cmdUninstall } from "./commands/install.ts";
import { cmdPR } from "./commands/pr.ts";
import { cmdStack } from "./commands/stack.ts";
import { mapNaturalLanguage } from "@/core/workflow/nl.ts";
import { registerTransportProviders } from "@/transports/register.ts";

registerTransportProviders();

const HELP = `
keelson — universal ticket workflow (harness-agnostic)

Usage:
  keelson [--json] [--model <id|alias>] [--provider <id>] [--transport <mcp|cli|api>] [--host <github|gitlab>] [--cwd <dir>] [--config key=value]... <command> [args]

Config precedence (low → high): defaults < .keelson/config.json < AGENTS.md/CLAUDE.md < skills < commands
  (\`\`\`keelson JSON blocks) < env < flags. --config overrides any field, e.g. --config commit.allowBody=true

Commands:
  install                 Install the Keelson skill for your agents in every repo (~/.claude/skills, ~/.agents/skills) --yes
  uninstall               Remove the user-level Keelson skill
  init                    Detect harnesses/providers/transports/git, write .keelson/config.json, generate integrations (--no-skills, --no-hook)
  doctor                  Verify harness/provider/transport/git/auth/capabilities/config/integration
  detect                  Show current environment (branch/ticket/PR/stack) [+ --json]
  configure               Get/set config  (--get, --provider, --transport, --host, --model, --base, --branch-format, --transport-priority, --harness, --install-harness)
  configure --list-providers                    List builtin + custom ticket providers
  configure --add-provider <id> [--type ...] [--cli ...] [--api-env ...] [--mcp-keyword ...] [--set]
                          Register another ticket system (e.g. youtrack, asana, azure-boards)
  configure --remove-provider <id>              Remove a custom provider
  status                  Current branch/ticket/PR/stack summary
  ticket [find|create]    Ticket discovery (find: --query; create: --title [--body] --yes)
  branch                  Plan/create branch (--ticket, --no-ticket, --type, --dry-run, --yes)
  pr                      Plan/create PR (GitHub) (--ticket, --no-ticket, --create-ticket, --base, --draft, --dry-run, --yes)
                          Text: --summary, --description, --testing, --type, --title (template: .keelson/pr-template.md)
  mr                      Plan/create MR (GitLab, same flags as pr)
  stack [status|create|push|update|sync|rebase|next|previous]
                          Stack-aware workflow (gh stack == stack status)
  commit                  Commit following the conventions (-m "<msg>" | --summary <text> [--type --scope]) --yes
  commit lint             Check a message (--file <path> | -m "<msg>"); exit 1 when it breaks the rules
  commit hook             Install the commit-msg hook that enforces the conventions (--yes, --force)

Deciding (for agents):
  pr/mr and branch never prompt. When the ticket is ambiguous they return a decision:
  exit 3, status "ask", and options[] where each option carries the exact command to
  re-invoke. Present the options to the human; never invent a ticket id.
  Flags that make the flow deterministic (for CI): --ticket <id> | --no-ticket, plus --yes.

Exit codes:
  0  success, or a plan shown with nothing applied
  1  the operation failed (provider, git host, network)
  2  usage error (unknown command, or conflicting flags)
  3  a human decision is required; nothing was created

Mutation:
  --yes authorizes. --json only chooses the output format, so "pr --json" plans and
  "pr --json --yes" creates.

Natural language (via harness skills):
  "gh stack" / "show my PR stack" → stack status · "create a PR stack" → stack create
  "push/update/sync/rebase the stack" → stack push|update|sync|rebase · "what PR comes next?" → stack next

Model:
  --model <id|economy|balanced|capable> · default "economy" (cheapest per harness)
  Precedence: --model > KEELSON_MODEL env > project config > global config

Examples:
  keelson init --all-harnesses
  keelson doctor
  keelson stack status
  keelson branch --ticket AUTH-421 --yes
  keelson pr --json                       # ask first; nothing is created
  keelson pr --create-ticket --yes        # draft a ticket from the diff, then open the PR
  keelson pr --no-ticket --yes            # open the PR with no ticket
`.trim();

export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const { globals, rest: rawRest } = parseGlobal(argv);
  // Be liberal: split a quoted multi-word command ("stack status" → stack status) so
  // harness invocations route correctly regardless of shell quoting. Only the command
  // word is split: flag values like `--title "Fix login"` must stay whole.
  const [head, ...tail] = rawRest;
  const rest = head !== undefined && head.includes(" ") ? [...head.trim().split(/\s+/), ...tail] : rawRest;
  const [cmd, ...args] = rest;

  if (globals.shouldShowHelp || !cmd || cmd === "help" || cmd === "--help") {
    out(globals, HELP + "\n");
    return;
  }

  switch (cmd) {
    case "init": return cmdInit(globals, args);
    case "doctor": return cmdDoctor(globals);
    case "detect": return cmdDetect(globals);
    case "configure": return cmdConfigure(globals, args);
    case "status": return cmdStatus(globals);
    case "ticket": return cmdTicket(globals, args);
    case "branch": return cmdBranch(globals, args);
    case "pr": return cmdPR(globals, args, false);
    case "mr": return cmdPR(globals, args, true);
    case "stack": return cmdStack(globals, args);
    case "commit": return cmdCommit(globals, args);
    case "install": return cmdInstall(globals, args);
    case "uninstall": return cmdUninstall(globals);
    default: {
      // NL fallback: "keelson gh stack" etc.
      const mapped = mapNaturalLanguage([cmd, ...args].join(" "));
      if (mapped) {
        const parts = mapped.split(" ");
        if (parts[0] === "stack") return cmdStack(globals, parts.slice(1));
        if (parts[0] === "branch") return cmdBranch(globals, []);
        if (parts[0] === "pr") return cmdPR(globals, [], false);
        if (parts[0] === "mr") return cmdPR(globals, [], true);
      }
      out(globals, `Unknown command: ${cmd}\n\n${HELP}\n`);
      process.exitCode = 2;
    }
  }
}

const isMain = import.meta.main ?? import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  await main();
}
