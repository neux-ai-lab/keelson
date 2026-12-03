# Core concepts

- **Harness** — the AI coding tool (codex, claude-code, opencode, cursor, gemini). Detected by multi-signal scoring (dirs + marker files + config content), each with confidence + evidence. Multi-harness repos supported.
- **Provider** — ticket system (linear, jira, github-issues, generic). Detected from branch names + commit/PR text + docs + env + config + CLI/MCP availability. No single keyword decides.
- **Transport** — how the provider is reached (mcp, cli, api). Orthogonal to provider: any provider × any transport. Priority default `mcp > cli > api`; `selectTransport` falls back when the preferred is unavailable (auto for reads, confirm for writes).
- **Repository / Branch / Ticket / ChangeRequest / Stack / Dependency** — see `src/core/models.ts`. `ChangeRequest` is the provider-neutral PR/MR.
- **Stack** — ordered `StackItem[]` + `Dependency[]` (`depends_on`/`blocks`), built by walking `base↔head` edges from the ultimate base (`main` default).
- **Capabilities** — each adapter reports what it can do (`findTickets…manageStacks`); workflows degrade gracefully when something is missing.

# Configuration

- Project: `.keelson/config.json` — `provider, transport, transportPriority, repository{host,defaultBase}, branch{format}, pullRequest{autoLink,detectStacks,avoidDuplicates}, model{default,aliases}, harnesses`.
- Global: `~/.keelson/config.json` (same schema, sparse ok).
- Env: `KEELSON_PROVIDER|TRANSPORT|HOST|BASE|MODEL|BRANCH_FORMAT|TRANSPORT_PRIORITY`.
- Flags: `--provider --transport --host --model` (+ `--cwd`).
- `configure --get` prints effective config; setters persist to project config. `--install-harness all|<ids>` regenerates skills.

# Harness detection & integrations

Signals: `.codex/`, `.claude/`, `.opencode/`, `.cursor/`, `.cursor/rules/`, `.gemini/`, `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `opencode.json[c]`, Cursor settings content. Confidence = sum of signal weights (capped .99) with evidence list.

Integrations are thin: `.agents/skills/keelson/SKILL.md` (Codex), `.claude/…`, `.opencode/…`, `.cursor/rules/keelson.mdc`, `.gemini/…`, `KEELSON.md`. `keelson install` writes the same skill user-level to `~/.claude/skills/keelson/` (Claude Code) and `~/.agents/skills/keelson/` (Codex, OpenCode, Gemini CLI). They all point at the CLI + NL table and restate workflow/safety rules. Generate with `init` or `configure --install-harness`.

# Providers

- **Linear** — keys `TEAM-123`, `linear.app` URLs, `LINEAR_API_KEY`, `linear` CLI/MCP. Adapters: CLI (`linear issue … --json`), API (GraphQL), MCP (detected only — the CLI cannot call agent MCP tools yet; falls back to CLI/API).
- **Jira** — `atlassian`/`jira.` refs, `JIRA_URL|JIRA_API_TOKEN`, `jira` or `acli` CLI/MCP. Adapters: CLI, REST API; MCP detected only.
- **GitHub Issues** — `#NNN` refs, `gh` CLI, `GH_TOKEN`, `.github/`. Adapters: `gh issue … --json`, REST API.
- **Generic** — in-memory fallback so workflows are testable without credentials.
- **Custom (otro sistema)** — register your own with `configure --add-provider`:

```bash
keelson configure --add-provider youtrack --yes \
  --display-name YouTrack --type generic \
  --cli yt --api-env YOUTRACK_TOKEN \
  --mcp-keyword youtrack --keyword youtrack \
  --ticket-pattern '\b(YT-\d+)\b' --set
keelson configure --list-providers
keelson configure --remove-provider youtrack
```

`type` reuses a known operation family (`linear|jira|github-issues|generic`, default `generic` = local tracking); the rest (`cli`, `apiEnv`, `mcpKeywords`, `keywords`, `ticketPattern`) tunes detection. After `--set`, detection, transports, `doctor` and ticket commands treat it as a first-class provider.

# Transports & fallback

Detection is grounded in what EXISTS: MCP servers are found by scanning harness MCP configs (`.mcp.json`, `.cursor/mcp.json`, `opencode.json[c]`, `.codex/config.toml`, `.gemini/settings.json`, plus `~/.codex/config.toml` / `~/.cursor/mcp.json` and `MCP_SERVERS`); CLIs by probing PATH binaries per provider (`linear`; `jira`/`acli`; `gh`; custom `cli` bins); API by token env vars. `transportPriority` configurable. If configured transport scores below threshold, `selectTransport` picks the next available and reports `hasFallenBack + reason` (surfaced in `doctor`/`detect`).

`init` shows what exists (MCP servers + CLI binaries with versions) and ASKS which method to use when nothing is confident or two methods are tied — you pick from `mcp/cli/api`, or pass `--transport` / `--yes` to skip the question. `doctor` lists every method with ✓/○/✗ status.

# Git: GitHub PRs & GitLab MRs

- GitHub: `gh pr list/view/create/edit --json`; stack from `headRefName/baseRefName`.
- GitLab: `glab mr list/view/create/update --output json`; ids `!N`; nouns mapped to Merge Request/MR.
- Display mapping only — core stores `ChangeRequest`. `extractTickets` picks up `TEAM-123` and `Closes #N` from titles/bodies.

# Workflows (branch / ticket / PR)

1. `branch`: resolve ticket (explicit > branch signal > search; `--no-ticket` honored) → reuse existing branch or create per `branch.format` (`{type}/{ticket}-{slug}` default `feat/…`). Multiple matches → ask.
2. `ticket find`: scored search, strong single match returned, ambiguous → candidate list (never guess). `ticket create --title … --yes` only with confirmation (no-ticket flow prints detected summary + asks).
3. `pr`/`mr`: inspect diff+commits+existing CRs → look the ticket up in the real provider → reuse if the branch already has a CR → return a **decision** (exit 3) when the ticket is ambiguous or the ticket already has sibling open CRs → else create with title/body from actual changes + a provider-correct link line + correct base (stack-parent heuristic or `--base`).

### The decision protocol

`pr`, `mr` and `branch` never prompt: an agent cannot answer a prompt, and a prompt hangs CI. When a human must choose, the command exits **3** with `status:"ask"` and a `decision` whose every option carries the exact command that enacts it. The agent relays `question` + all `options[].label`, then runs the chosen `options[i].command` verbatim; an option carrying `placeholder:"TICKET_ID"` is filled only from what the human typed, never inferred.

Four kinds, and the third is the one that matters most: `ticket-candidates` (several match), `ticket-missing` (searched, found nothing — creating is offered), `ticket-unknown` (**could not search** — creating is NOT offered, since a ticket may exist and a transient outage would otherwise spawn duplicates), `cr-siblings` (open CRs elsewhere on the same ticket: separate CR, or stack on one).

Why provider-ranked results always ask: `scoreTicketMatch` only reads ticket titles and needs ~75% query-word overlap, so a query derived from file paths and commit subjects would discard genuine matches. `matched` is therefore reserved for id-grade evidence (an explicit `--ticket`, or an id in the branch name that the provider confirmed exists); anything the provider ranked goes to the human.

`--yes` authorizes mutation, `--json` only selects the output format — so `pr --json` plans and `pr --json --yes` creates.

# Stacks

- `stack status` — tree + Current branch/PR, Parent, Next, Ticket. `gh stack`/`pr stack`/`show my stack` all map here.
- `stack create [--units a,b,c] [--ticket ID] [--base main]` — validates no existing stack (or `--add-current`), emits ordered branch/base plan, creates with `--yes` in dependency order, links every CR to the ticket.
- `stack push` — pushes branches in order, creates missing CRs, skips existing (no duplicates).
- `stack update|sync` — inspects state, detects parent-merged retargets, prints plan, applies only with `--yes`. `rebase` additionally warns (destructive).
- `stack next|previous` — dependency-aware neighbors.
- Parent-merged: `#100 merged` + `#101 → old-base` yields transition `#101 → main`, shown before anything changes.

# gh-stack / pr-stack

There is no native `gh stack`. Skills and CLI map `gh|git|pr stack`, `show my (PR) stack`, `what's in this stack?` → `stack status`. Full NL table in `src/core/workflow/nl.ts` and every generated skill.

# Extending

- New provider: implement `TicketProvider` in `src/providers/<id>.ts`, `registerTicketProvider("<id>", …)`. No core edits.
- New transport: subclass `BaseTransportProvider` in `src/transports/adapters.ts` (`<provider>:<transport>` id).
- New git host: implement `GitProvider` in `src/git/providers.ts`, extend `gitProviderFor`.
- New harness: add spec entry in `HARNESS_SPECS` + target in `INTEGRATION_TARGETS`; skill body is shared.
- New alias: extend `model.aliases` in config; resolution is data-driven.

# Troubleshooting

- `doctor` first (`--json` for scripts). Check transport fallback note + capability matrix + config validity + skill presence.
- No git remote → host falls back to config/default with low confidence; set `configure --host gitlab`.
- Provider confidence < 0.5 → `init` asks; or `configure --provider linear`.
- MCP stub errors ("wire harness MCP tools") → set `transportPriority` to `cli,api` or configure tokens.
- `gh`/`glab` missing → stack/PR listing returns empty (not an error); install CLI or use API transport.
- Model surprising? `detect` shows `requested → resolved (harness)`; check `KEELSON_MODEL` env and `model.aliases`.
