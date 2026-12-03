<p align="center">
  <img src="assets/banner.svg" alt="Keelson — the ticket-aware Git & PR-stack backbone for AI coding agents" width="100%">
</p>

<p align="center">
  <b>Your agent writes the code. Keelson makes sure it lands on the right ticket, the right branch, the right base — and reads like your team wrote it.</b>
</p>

<p align="center">
  <a href="#supported-agents">Agents</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#talk-to-your-agent">Prompts</a> ·
  <a href="#how-agents-decide-the-decision-protocol">Decision protocol</a> ·
  <a href="#commits-and-prs-that-read-like-your-team">Conventions</a> ·
  <a href="#adding-a-provider">Add a provider</a> ·
  <a href="#command-reference">Commands</a>
</p>

---

## Why

Ask an AI agent to "open a PR" and it will — without checking whether a ticket exists, whether
a PR for that work is already open, whether the branch should be stacked on another PR, or what
your team's commit style is. It will also sign its work with `Co-Authored-By` lines and session links.

**Keelson** is a CLI that agents call instead of `git commit`, `gh pr create` or `glab mr create`. It:

- **Finds the ticket** in your real tracker (Linear, Jira, GitHub Issues, or your own) and **never guesses** —
  when it is ambiguous it returns a question with ready-to-run answers.
- **Never duplicates**: reuses the existing branch / PR, detects sibling PRs on the same ticket.
- **Understands stacks**: PR → dependent PR chains, built from the real base↔head graph (`gh stack` just works).
- **Writes commits and PR text to your conventions** — and rejects AI attribution (CLI + `commit-msg` hook).
- **Asks before it changes the rules**: "the PR shouldn't list files" becomes a question — this time only,
  project config, global config, or a team rule in `CLAUDE.md`.

One CLI, one config, every agent. The agent-specific part is a thin generated skill that points at the CLI.

## Supported agents

| Agent | Every repo (`keelson install`) | One repo (`keelson init`) |
|---|---|---|
| **Claude Code** | `~/.claude/skills/keelson/SKILL.md` | `.claude/skills/keelson/SKILL.md` |
| **Codex** | `~/.agents/skills/keelson/SKILL.md` | `.agents/skills/keelson/SKILL.md` |
| **OpenCode** | `~/.agents/skills/keelson/SKILL.md` | `.opencode/skills/keelson/SKILL.md` |
| **Gemini CLI** | `~/.agents/skills/keelson/SKILL.md` | `.gemini/skills/keelson/SKILL.md` |
| **Cursor** | — (no global rules file) | `.cursor/rules/keelson.mdc` |
| **Any other agent** | — | `KEELSON.md` (point your agent's instructions at it) |

Codex, OpenCode and Gemini CLI all read `~/.agents/skills`, so one file serves the three.
Every agent shares the same per-repo `.keelson/config.json`.

- **Ticket providers** — Linear, Jira, GitHub Issues, `generic` (local tracking), plus any system you register.
- **Transports** — CLI (`linear`, `jira`/`acli`, `gh`) and API (tokens). MCP servers are detected, but the
  CLI cannot call an agent's MCP tools yet, so it uses CLI/API (see [Transports](#transports)).
- **Git hosts** — GitHub pull requests (`gh`) and GitLab merge requests (`glab`).

## Quick start

One command — installs the binary and teaches your agents Keelson in **every** repo:

```bash
curl -fsSL https://raw.githubusercontent.com/neux-ai-lab/keelson/main/install.sh | sh
```

It downloads the binary for your machine (macOS / Linux, arm64 / x64) from GitHub Releases,
verifies its checksum, puts it in `~/.local/bin` and runs `keelson install`, which writes the skill
where Claude Code, Codex, OpenCode and Gemini CLI load user skills. You also need `git`, and
`gh` (GitHub) or `glab` (GitLab).

That's it. The first time you ask your agent for a commit or a PR in a repo, it runs
`keelson init --yes --no-skills` there by itself: detects the tracker and git host, writes
`.keelson/config.json` and the PR template, installs the commit-msg hook.

| Option | |
|---|---|
| `KEELSON_VERSION=v0.1.0` | install a specific release |
| `KEELSON_INSTALL_DIR=/usr/local/bin` | install the binary elsewhere |
| `KEELSON_NO_SKILL=1` | binary only, no agent skill |

**Per repo instead** (or for Cursor, or to commit the skill so teammates get it): run
`keelson init --yes` in the repo — `--all-harnesses` for every agent, `--no-hook` to skip the hook.
`keelson doctor` shows what was detected and installed; `keelson uninstall` removes the user-level skill.

**From source** (needs [Bun](https://bun.sh) ≥ 1.3):

```bash
git clone git@github.com:neux-ai-lab/keelson.git && cd keelson && bun install
ln -s "$PWD/src/cli/index.ts" ~/.local/bin/keelson   # runs from source; `git pull` updates it
keelson install --yes
```

## Talk to your agent

Once the skill is installed you don't run Keelson — your agent does. Just ask:

| You say | Your agent runs |
|---|---|
| "Commit this" | `keelson commit --summary "…" --yes` → `fix(AUTH-42): refresh tokens before they expire` |
| "Open a PR" / "Haz un PR" | `keelson pr --json --summary "…" --testing "…"`, then `--yes` |
| "Create a branch for this" | `keelson branch --json` (asks if several tickets match) |
| "Show my stack" / "gh stack" | `keelson stack status` |
| "Push the stack" | `keelson stack push --yes` — pushes in order, opens missing PRs |
| "Update the stack" (parent merged) | `keelson stack update` → retarget plan, applied with `--yes` |
| "The PR shouldn't have the file list" | `keelson configure --propose …` → asks where to save the rule |

A full example — you, on branch `fix/AUTH-42-token-refresh`:

> **"I fixed the token refresh. Commit it and open a PR."**

```text
$ keelson commit --summary "refresh tokens before they expire" --yes
Committed 3f2a91c: fix(AUTH-42): refresh tokens before they expire

$ keelson pr --json --summary "Refresh access tokens 60s before expiry so requests stop failing with 401." \
    --testing "bun test; manual login + 15 min idle" --yes
Created Pull Request #128: fix(AUTH-42): refresh access tokens before expiry (fix/AUTH-42-token-refresh → main)
```

```md
Closes AUTH-42 (https://linear.app/acme/issue/AUTH-42)

## Summary
Refresh access tokens 60s before expiry so requests stop failing with 401.

## Changes
- fix(AUTH-42): refresh tokens before they expire

## Files
- src/auth/token.ts

## How to test
bun test; manual login + 15 min idle
```

No `Co-Authored-By`. No session link. No "Generated with".

## How agents decide: the decision protocol

Agents can't answer interactive prompts, and a prompt hangs CI. So **Keelson never prompts**.
When a human has to choose, the command exits **`3`**, creates nothing, and returns the question as data —
every option carries the exact command that enacts it:

```json
{
  "status": "ask",
  "decision": {
    "kind": "ticket-missing",
    "question": "I could not find a ticket matching this work. How should I proceed?",
    "detected": ["- branch: feat/password-reset", "- base: main (3 files, 2 commits)"],
    "options": [
      { "id": "create-ticket", "label": "Create a ticket from this diff and attach it",
        "command": "keelson pr --json --base main --create-ticket --yes" },
      { "id": "no-ticket", "label": "Open the PR with no ticket",
        "command": "keelson pr --json --base main --no-ticket --yes" },
      { "id": "named-ticket", "label": "Attach a ticket the user names",
        "command": "keelson pr --json --base main --ticket \"<TICKET_ID>\" --yes",
        "placeholder": "TICKET_ID" }
    ]
  },
  "hasAppliedChanges": false
}
```

The agent shows the question and **every** option, then runs the chosen `command` verbatim.
A `placeholder` is filled only with what the human typed — never inferred.

| `decision.kind` | When |
|---|---|
| `ticket-candidates` | several tickets match — which one? |
| `ticket-missing` | searched and found nothing — creating one **is** offered |
| `ticket-unknown` | the tracker could not be reached — creating is **not** offered (a ticket may exist) |
| `cr-siblings` | the ticket already has open PRs elsewhere — separate PR, or stack on one? |
| `branch-candidates` | several existing branches could be this work |
| `config-change` | a convention change — this time only, project, global, or team rule? |

| Exit code | Meaning |
|---|---|
| `0` | success, or a plan shown with nothing applied |
| `1` | the operation failed (tracker, git host, network) |
| `2` | usage error, or text that breaks the conventions |
| `3` | a human decision is required; nothing was created |

**`--yes` authorizes, `--json` only formats.** `pr --json` plans; `pr --json --yes` creates.
For a run that must never ask (CI), pass `--ticket <id>` or `--no-ticket`, plus `--yes`.

## Commits and PRs that read like your team

Defaults (all of them written into `.keelson/config.json` by `init`):

- **Commits**: one [Conventional Commits](https://www.conventionalcommits.org) subject line —
  `type(TICKET): summary`, ≤ 72 chars, no period. **No body. No trailers.**
- **PR/MR titles**: same shape. **Descriptions** rendered from `.keelson/pr-template.md`
  (ticket link, Summary, Changes, Files, How to test); empty sections are dropped.
- **AI attribution is rejected** everywhere: `Co-Authored-By`, `Claude-Session`, `claude.ai/code` links,
  "Generated with …", `noreply@anthropic.com`, 🤖.

Enforced three times: the generated skill tells the agent, `keelson commit`/`pr` lint before writing,
and the `commit-msg` hook rejects a plain `git commit` that breaks the rules.

### Which rules win

```
built-in defaults < ~/.keelson/config.json < .keelson/config.json
  < AGENTS.md / CLAUDE.md < skills < commands < KEELSON_* env < flags (--config key=value)
```

What your team writes for its agents beats the config file. Put a `keelson` block in any of those files
and both the CLI and the hook apply it:

````md
```keelson
{ "commit": { "allowBody": true }, "pullRequest": { "omitSections": ["Files"] } }
```
````

### Changing a rule

Tell your agent "the PR shouldn't have the file list" and it asks instead of silently editing anything:

```text
Options:
1. Save in the project config (.keelson/config.json) (recommended)
2. Save as a team rule in CLAUDE.md (wins over the config file)
3. Save in the global config (~/.keelson/config.json) for every repo
4. Only this time — nothing is saved
```

Full reference: [`docs/CONVENTIONS.md`](docs/CONVENTIONS.md).

## Adding a provider

### Ask your agent

> **"We track work in YouTrack — keys look like `YT-123`, the CLI is `yt`, the token is in `YOUTRACK_TOKEN`. Add it to Keelson."**

The agent registers it:

```bash
keelson configure --add-provider youtrack --yes \
  --display-name YouTrack --type generic \
  --cli yt --api-env YOUTRACK_TOKEN \
  --mcp-keyword youtrack --keyword youtrack \
  --ticket-pattern '\b(YT-\d+)\b' --set
```

From then on, detection, `doctor`, branch names and PR links treat `YT-123` as a ticket of a first-class provider.

| Flag | What it does |
|---|---|
| `--type` | which operation family to reuse: `linear`, `jira`, `github-issues`, or `generic` (local tracking) |
| `--cli`, `--api-env`, `--mcp-keyword` | how to detect that the tracker is reachable |
| `--keyword`, `--ticket-pattern` | how to recognise it in branches, commits and docs |
| `--set` | make it the current provider |

`--type` matters: a self-hosted Jira under another name is `--type jira` and works fully. A system with
its own API (YouTrack, Asana, Azure Boards…) registered as `generic` is detected and tracked locally;
to **search and create** real tickets it needs an adapter. List or remove with
`configure --list-providers` / `--remove-provider <id>`.

### Writing an adapter

Ask your agent to do it in this repo — the `architecture` skill in `.claude/skills/` tells it where each
piece goes:

> **"Add a YouTrack adapter to Keelson with CLI and API transports."**

1. `src/transports/youtrack/{cli,api}-adapter.ts` — extend `BaseTransportProvider`; validate every payload
   with a Zod schema in `src/transports/schemas.ts`; report honest `capabilities()`.
2. Register them in `src/transports/register.ts` (`registerTicketProvider("youtrack:cli", …)`).
3. Add detection signals in `src/core/discovery/provider.ts` and a link style in `src/core/workflow/ticket-links.ts`.
4. Tests in `tests/`, then `bun run check && bun test`.

No core changes are needed: workflows only talk to the `TicketProvider` interface.

## Adding an agent

1. Add a detection spec in `src/core/discovery/harness.ts`.
2. Add a target in `INTEGRATION_TARGETS` (`src/integrations/generate.ts`) — where its skill file lives.
3. Optional: its cheapest model in `ECONOMY_DEFAULTS` (`src/core/config/model.ts`).

The skill text is shared (`src/integrations/skill-body.ts`), so every agent follows the same rules.

## Transports

How Keelson reaches the tracker, tried in `transportPriority` order (default `mcp → cli → api`):

| Provider | CLI | API (env) | MCP |
|---|---|---|---|
| Linear | `linear` | `LINEAR_API_KEY`, `LINEAR_TEAM` | detected, not callable yet |
| Jira | `jira` / `acli` | `JIRA_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`, `JIRA_PROJECT` | detected, not callable yet |
| GitHub Issues | `gh` | `GH_TOKEN`, `GITHUB_REPOSITORY` | — |

MCP servers live inside the agent, so the CLI cannot call them; a transport that cannot search tickets is
skipped and `doctor` says so. If the tracker can't be reached at all, PRs still work — you get a
`ticket-unknown` decision instead of a guess.

## Configuration

`.keelson/config.json` — shared by every agent, every value written out (excerpt):

```json
{
  "version": 1,
  "provider": "linear",
  "transport": "cli",
  "repository": { "host": "github", "defaultBase": "main" },
  "branch": { "format": "{type}/{ticket}-{slug}" },
  "commit": { "format": "{type}({scope}): {summary}", "maxSubjectLength": 72, "allowBody": false, "allowTrailers": false },
  "pullRequest": { "titleFormat": "{type}({scope}): {summary}", "template": ".keelson/pr-template.md", "omitSections": [] },
  "model": { "default": "economy" }
}
```

`model.default: "economy"` picks the cheapest model per agent (Claude Code → `haiku`, Codex → `gpt-5-mini`,
Gemini → `gemini-flash-lite`, …). Change any value with `keelson configure --config key=value`.

## Command reference

| Command | What it does |
|---|---|
| `install` / `uninstall` | add / remove the skill for every repo (`~/.claude/skills`, `~/.agents/skills`) |
| `init` | set up a repo: `.keelson/config.json`, PR template, hook, per-repo skills (`--no-skills`) |
| `doctor` / `detect` | verify the setup / show branch, ticket, PR and stack (`--json`) |
| `status` | branch, ticket, PR, stack and dirty-tree summary |
| `ticket find` / `ticket create` | search without duplicates / create (only with `--yes`) |
| `branch` | reuse or create the branch for a ticket |
| `pr` / `mr` | resolve the ticket, reuse or create the PR/MR with the right base, link and text |
| `commit` | compose + lint + commit (`--summary` or `-m`); `commit lint`, `commit hook` |
| `stack status · create · push · update · sync · rebase · next · previous` | stacked PRs; destructive steps show a plan first |
| `configure` | get/set config; `--propose`, `--global`, `--instruction <file>`, `--add-provider` |

Global flags: `--json`, `--config key=value`, `--provider`, `--transport`, `--host`, `--model`, `--cwd`.
Commands that change anything need `--yes`.

## Development

```bash
bun install
bun test           # unit + end-to-end tests against real temporary git repos
bun run check      # tsc --noEmit && eslint .
bun run compile    # ./dist/keelson
```

Releases: push a tag (`git tag v0.1.0 && git push origin v0.1.0`). The release workflow tests,
builds the four binaries on native runners, runs each one, and publishes them with `SHA256SUMS`.

Code conventions (200-line files, no `any`, Zod at every boundary, kebab-case) are agent skills in
`.claude/skills/` and enforced by `eslint.config.js`. Architecture: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) ·
Guide: [`docs/GUIDE.md`](docs/GUIDE.md) · Conventions: [`docs/CONVENTIONS.md`](docs/CONVENTIONS.md).

<p align="center"><img src="assets/logo.svg" alt="Keelson logo" width="64"></p>
