# Commit and PR/MR conventions

keelson writes the commit messages and PR/MR text itself, from the actual work, and
rejects anything that breaks the project rules. The defaults keep the history and the PRs
reading as the team's work: no AI co-authors, no session links, no "Generated with" footers.

## Commits

```bash
keelson commit --summary "add password reset" --yes      # feat(AUTH-42): add password reset
keelson commit --summary "handle expired tokens" --type fix --scope api --yes
keelson commit -m "fix(AUTH-42): handle expired tokens" --yes
keelson commit lint -m "feat: x"                          # exit 1 when it breaks the rules
keelson commit hook --yes                                 # install the commit-msg hook
```

| Rule | Default |
|---|---|
| Format | `{type}({scope}): {summary}` ([Conventional Commits](https://www.conventionalcommits.org)) |
| Scope | the ticket id from the branch (`feat/AUTH-42-…` → `AUTH-42`); omitted when there is none |
| Types | feat, fix, refactor, perf, test, docs, build, ci, chore, style, revert |
| Subject | ≤ 72 characters, imperative, lowercase start (acronyms kept), no trailing period |
| Body | **not allowed** — subject line only |
| Trailers | **not allowed** — no `Co-Authored-By`, `Claude-Session`, `Signed-off-by`, … |
| AI attribution | **always rejected**: co-author lines, `claude.ai/code` links, "Generated with Claude", `noreply@anthropic.com`, 🤖 |

The type is inferred from the branch prefix (`fix/…`, `feature/…` → `feat`), then from
earlier conventional commits, then `feat`.

### Enforcement

1. **The generated skill** tells every harness to use `keelson commit` and that these
   rules override its own default attribution.
2. **`keelson commit`** lints before committing and refuses with the reasons (exit 2).
3. **The `commit-msg` hook** (installed by `init`, or `commit hook --yes`) rejects any
   commit that breaks the rules — including a plain `git commit` from a harness that
   appended `Co-Authored-By`. It only reads config and the branch, so it is fast.
   An existing hook not managed by keelson is never replaced without `--force`.

## PR/MR title and description

```bash
keelson pr --json \
  --summary "Let users reset their password by email." \
  --testing "bun test; manual reset flow on staging" \
  [--description "<longer context>"] [--type fix] [--title "<override>"]
```

- **Title**: `{type}({scope}): {summary}`, ≤ 72 characters. Scope is the ticket id.
- **Description**: rendered from a template. Sections whose content is empty are dropped,
  so nothing ships as a placeholder.
- **AI attribution** in the title or description is rejected (exit 2), same patterns as commits.
- `stack push` uses the same template for every PR it opens, each described by its own commits.

### Template

`init` writes `.keelson/pr-template.md` (never overwritten) — edit it freely.
Lookup order: `pullRequest.template` → `.keelson/pr-template.md` → built-in.
Host templates (`.github/pull_request_template.md`) are not used automatically: they are
forms for humans and contain none of the tokens below. Copy one and add tokens to use it.

| Token | Value |
|---|---|
| `{summary}` | `--description`, else `--summary`, else the ticket title / first commit |
| `{commits}` | bullet list of commit subjects (no SHAs) |
| `{files}` | bullet list of changed files (first 20) |
| `{testing}` | `--testing` |
| `{ticket_link}` | `Closes #42` / `Relates to PROJ-1` — the syntax that works for provider × host |
| `{ticket}` `{type}` `{base}` | ticket id, change type, target branch |

Keep `{ticket_link}` (or any free text) **above** the first heading: text after the last
heading belongs to that section and stops an empty one from being dropped.

## Configuration

Every rule lives in `.keelson/config.json` — `init` writes all of them out, so nothing
is implicit (`keelson configure --fill-defaults` does the same for an older file, and
`doctor` flags any section the file leaves out):

```json
{
  "commit": {
    "format": "{type}({scope}): {summary}",
    "types": ["feat", "fix", "refactor", "perf", "test", "docs", "build", "ci", "chore", "style", "revert"],
    "maxSubjectLength": 72,
    "allowBody": false,
    "allowTrailers": false,
    "requireTicket": false,
    "forbiddenPatterns": ["^co-authored-by:", "claude-session:", "claude\\.ai/code", "generated with \\[?claude", "noreply@anthropic\\.com", "🤖"]
  },
  "pullRequest": {
    "titleFormat": "{type}({scope}): {summary}",
    "maxTitleLength": 72,
    "template": ".keelson/pr-template.md",
    "omitSections": [],
    "forbiddenPatterns": ["…same as commit…"]
  }
}
```

`forbiddenPatterns` are case-insensitive regexes matched per line. Setting the list
replaces the defaults, so keep the AI-attribution entries when you add your own.
Change a value with `keelson configure --config commit.maxSubjectLength=60`.

## Changing a convention: always asked

When someone tells the agent "the PR shouldn't have the file list" or "commits can have a
body", it does not apply the change silently. It maps the request to config keys and asks
where the rule should live:

```bash
keelson configure --propose --reason "el PR no debe tener la lista de archivos" \
  --config 'pullRequest.omitSections=["Files"]' --json        # exit 3, nothing saved
```

```text
"el PR no debe tener la lista de archivos" changes the conventions. Should it apply only
this time, or be saved — and where?

Detected:
- pullRequest.omitSections: [] → ["Files"]

Options:
1. Save in the project config (.keelson/config.json) (recommended)
   keelson configure --config 'pullRequest.omitSections=["Files"]'
2. Save as a team rule in CLAUDE.md (wins over the config file)
   keelson configure --instruction 'CLAUDE.md' --config 'pullRequest.omitSections=["Files"]'
3. Save in the global config (~/.keelson/config.json) for every repo
   keelson configure --global --config 'pullRequest.omitSections=["Files"]'
4. Only this time — nothing is saved
   add to your next command: --config 'pullRequest.omitSections=["Files"]'
```

If an instruction file already sets that key, saving it in a config file would do nothing
(instructions win). The project and global options then say "no effect while CLAUDE.md
sets it", and the team-rule option — which edits that same file's block — is recommended.

`--instruction <file>` merges into the file's existing ```` ```keelson ```` block or appends
one at the end; the rest of the file is left untouched.

| Request | Key |
|---|---|
| PR without a section | `pullRequest.omitSections=["Files"]` (heading text, case-insensitive) |
| No ticket in PR titles | `pullRequest.titleFormat={type}: {summary}` |
| Commits may have a body / trailers | `commit.allowBody=true` / `commit.allowTrailers=true` |
| Every commit must reference the ticket | `commit.requireTicket=true` |
| "Never mention X" | `pullRequest.forbiddenPatterns` / `commit.forbiddenPatterns` (arrays replace — include the current list) |

A change no key expresses (rewording the description) is a template edit; the agent asks
"only this PR, or update `.keelson/pr-template.md`?" first.

## What wins: instructions over the config file

The config file is the baseline. What the team writes for its agents takes priority:

| Priority (low → high) | Source |
|---|---|
| 1 | built-in defaults |
| 2 | `~/.keelson/config.json` (global) |
| 3 | `.keelson/config.json` (project) |
| 4 | `AGENTS.md`, `GEMINI.md`, `.github/copilot-instructions.md`, `CLAUDE.md`, `.claude/CLAUDE.md`, `.cursor/rules/*` |
| 5 | skills — `.claude/skills/*/SKILL.md`, `.codex/skills`, `.opencode/skills`, `.gemini/skills`, `.agents/skills` |
| 6 | commands — `.claude/commands/**/*.md`, `.codex/prompts`, `.opencode/command(s)` |
| 7 | `KEELSON_*` environment variables |
| 8 | flags, including `--config key=value` |

**Rules the CLI reads itself.** Put a fenced `keelson` JSON block in any of those files.
The CLI and the commit-msg hook both apply it, and `doctor` lists the files that do:

````md
```keelson
{ "commit": { "allowBody": true, "maxSubjectLength": 100 } }
```
````

A block with an unknown key or invalid JSON is ignored with a warning on stderr.
keelson's own generated skill is never read as configuration.

**Rules in prose.** A sentence like "commit messages may include a body" in a skill or in
CLAUDE.md also wins, but only the agent can read it. The generated skill tells the agent to
pass such rules as `--config` flags (`--config commit.allowBody=true`); `keelson commit`
forwards them to the hook, so the hook enforces the same rules.

Overrides apply when a command runs; they are never written into the config file.

### Claude Code

Claude Code adds its own attribution unless told not to. Besides the hook, turn it off at
the source in `.claude/settings.json` — `"includeCoAuthoredBy": false`, or the `attribution`
setting in newer versions (check the Claude Code settings docs for the one your version uses).
The hook and the skill do not depend on it.
