# Architecture

```text
AI Harness → Harness Integration (thin skill) → keelson core → Provider adapter → Transport adapter
                                              ↘ Git adapter (GitHub/GitLab/generic)
```

## Layers

- `src/core/` — harness/provider/transport/git-agnostic. Models, capabilities, config+precedence+model resolution, discovery (scored, multi-signal), graph (stack build/order/render), policies (safety, duplicates), workflow planners (ticket/branch/CR/stack/NL). **Never imports adapters concretely.**
- `src/providers/` — `TicketProvider` interface + registry (`linear|jira|github-issues|generic`). New provider = new file + `registerTicketProvider`, no core changes.
- `src/transports/` — one adapter per file under `linear/`, `jira/`, `github-issues/` (`cli-adapter.ts`, `api-adapter.ts`, `mcp-adapter.ts`), sharing `base-provider.ts`; `schemas.ts` holds the Zod schemas for every CLI/HTTP payload; `adapters.ts` is the barrel. `selectTransport` implements priority + safe fallback.
- `src/git/` — `types.ts` (the `GitProvider` contract), one provider per file (`github-provider.ts` → `gh pr …`, `gitlab-provider.ts` → `glab mr …` with `!`-ids and MR nouns, `generic-provider.ts`), `schemas.ts` (Zod payloads), `adapters.ts` (payload → `ChangeRequest`), `extract-tickets.ts`, and `providers.ts` as the public barrel + host registry. Terminology mapped at display only.
- `src/integrations/` — generators emitting thin `SKILL.md`/`.mdc` files per harness. Skills contain the NL table + workflow/safety rules and shell out to the CLI.
- `src/cli/` — thin router + one file per command; all planning delegated to `core/workflow`.
- Every shell-out goes through `src/core/shell.ts`, so timeout, stderr and environment handling are uniform (it passes `env` explicitly — otherwise Bun resolves binaries against the PATH captured at startup).
- Decisions: `core/workflow/decisions.ts` (the envelope + prose renderer), `ticket-decisions.ts` (the builders and `decisionForDiscovery`), `ticket-links.ts` (provider × host link syntax), `work-signals.ts` / `ticket-drafts.ts` (what the diff says, and the ticket drafted from it). All pure; the CLI only renders.
- `src/cli/` glue for the flow: `ticket-lookup.ts` (query the provider, never throw, never silently empty), `ticket-phase.ts` (resolve the ticket or settle the command), `ticket-creation.ts` (`--create-ticket`, gated on capabilities), `invocation.ts` (compose the re-invocation command), `pr-output.ts` + `exit-codes.ts` (one output envelope, one exit-code contract).

## Key invariants

1. Stacks derived from `ChangeRequest{head,base}` graph; `stacks.json` is cache-only, remote wins.
2. No duplicates: reuse branch/PR on match; ask on ambiguity; create ticket/PR only with explicit confirmation.
3. Destructive ops (rebase/retarget/force-push/merge/close) display a plan and require `--yes`.
4. `gh stack` is always interpreted as `keelson stack status` — never executed natively.
5. Config precedence: defaults < global < project file < instruction files (AGENTS.md/CLAUDE.md < skills <
   commands, via ```` ```keelson ```` blocks) < env < flags (`--config`). The file holds every value; overrides
   apply at run time and are never written back. Same `.keelson/config.json` for every harness.
6. External data is parsed, not asserted: every config file, CLI JSON and HTTP response goes
   through a Zod schema at the boundary, and a payload that does not match is rejected.
7. Conventions are enforced, not documented: `eslint.config.js` carries a rule for each rule in
   `.claude/skills/` (file size, kebab-case names, boolean prefixes, `import type`, `@/` alias).
8. Ambiguity is returned, not resolved: no command prompts. A human choice comes back as a
   `Decision` (exit 3) whose options carry their own re-invocation commands.
9. "Found nothing" and "could not look" are distinct results. Only the first may offer to
   create a ticket.
10. Capabilities gate behavior, not just `doctor` output: `--create-ticket` is withheld when
   the provider reports `canCreateTicket: false`, and adapters under-promise by default.
11. Commit messages and PR/MR text are composed by core (`message-format.ts`, `commit-message.ts`,
   `pr-template.ts`) and linted before anything is written; AI attribution is rejected, and
   the `commit-msg` hook enforces the same rules for commits made outside the CLI.
