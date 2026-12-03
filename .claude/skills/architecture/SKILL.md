---
name: architecture
description: >
  Use when deciding where new code should live in keelson (Bun + TypeScript CLI):
  adding a command, a ticket provider (Linear/Jira/GitHub Issues/custom), a transport
  adapter (MCP/CLI/API), a git host (GitHub/GitLab), a harness integration, or a new
  decision kind. Trigger on "where should this go", "add support for X", "new command",
  "new provider". Do NOT trigger for typing questions (see `typescript`) or file-size
  and comment rules (see `code-constraints`).
metadata:
  version: 2.0
  collection: keelson
  replaces: noxen/architecture (React-only)
---

# keelson — Architecture

```text
AI harness → thin skill → CLI (src/cli) → core (src/core) → TicketProvider → Transport adapter
                                                         ↘ GitProvider (GitHub / GitLab / generic)
```

Full reference: `docs/ARCHITECTURE.md`. This skill is the "where does it go" cheat sheet.

## Where code lives

| Adding… | Goes in | Rule |
|---|---|---|
| Pure logic (planning, scoring, graph, policies) | `src/core/<area>/` | Never imports a concrete adapter, never shells out directly |
| A decision / ask | `src/core/workflow/*-decisions.ts` | Pure builder returning a `Decision`; the CLI only renders it |
| A ticket system | `src/providers/` + `registerTicketProvider` | No core changes needed |
| A way to reach a ticket system | `src/transports/<provider>/{cli,api,mcp}-adapter.ts` | Extend `base-provider.ts`; payload schema in `transports/schemas.ts` |
| A git host | `src/git/<host>-provider.ts` implementing `GitProvider` | Payload schema in `git/schemas.ts`, mapping in `git/adapters.ts`, register in `git/providers.ts` |
| A command | `src/cli/commands/<name>.ts` | Thin: parse args → call `core/workflow` → render via `pr-output.ts` / `format.ts` |
| A harness | `INTEGRATION_TARGETS` in `src/integrations/generate.ts` | Skill text stays in `skill-body.ts`; never duplicate workflow logic there |
| A shell-out | `src/core/shell.ts` | Every external process goes through it (timeout, stderr, explicit `env`) |

## Boundaries

- **External data is parsed, not asserted.** Config files, `gh`/`glab`/`acli` JSON and HTTP
  responses go through a Zod schema at the boundary; a mismatch is rejected.
- **Barrels are the public API.** Import `@/git/providers.ts` / `@/transports/adapters.ts`,
  not a sibling's internals.
- **Terminology at display only.** Internally everything is a `ChangeRequest`; "PR" vs "MR"
  and `#42` vs `!42` are rendered at the edge.
- **Always `@/`** across folders; relative imports only within the same folder.

## Invariants new code must keep

1. No command prompts. Ambiguity returns a `Decision` (exit 3) whose options carry their own
   re-invocation `command`.
2. `--yes` authorizes mutation; `--json` only formats.
3. "Found nothing" ≠ "could not look". Only the first may offer to create a ticket.
4. Capabilities gate behavior (`canCreateTicket: false` withholds `--create-ticket`);
   adapters under-promise by default.
5. Stacks come from the remote head↔base graph; `.keelson/stacks.json` is cache only.
6. Destructive ops (rebase, retarget, force-push, merge, close) show a plan and need `--yes`.
7. Every new convention ships with an ESLint rule in `eslint.config.js`.

## Tests

One `tests/<area>.test.ts` per area (`bun test`). Flow tests use `tests/pr-flow-harness.ts`
fakes instead of real `gh`/`glab`. Run `bun run check` before finishing.
