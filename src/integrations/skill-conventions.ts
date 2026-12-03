// The conventions part of the generated skill: which rules win, how to ask before
// changing one, and the commit / PR-MR text rules. Split from \`skill-body.ts\` for size.
export function conventionsSection(): string {
  return `## Which rules win

Lowest to highest: built-in defaults < \`.keelson/config.json\` < **AGENTS.md / CLAUDE.md
< skills < commands** < env < flags. What the team wrote for its agents beats the config file.

- A \`\`\`keelson\`\`\` JSON block in any of those files is read by the CLI and the commit
  hook directly (e.g. \`{ "commit": { "allowBody": true } }\`). \`keelson doctor\` lists them.
- A rule stated only in prose (in a skill, a command, AGENTS.md or CLAUDE.md) also wins: pass
  it as \`--config key=value\` (e.g. \`--config commit.allowBody=true\`,
  \`--config 'pullRequest.titleFormat={ticket}: {summary}'\`) so the CLI and hook apply it.
- The rules below are the defaults. Follow them unless one of those sources says otherwise.

## When the user asks to change a convention

"The PR shouldn't have X", "commits can have a body", "drop the ticket from titles":
**never just do it, and never edit a config file silently.** Ask where the rule lives:

1. Map the request to config keys (table below) and run
   \`keelson configure --propose --reason "<their words>" --config key=value [--config …] --json\`.
2. It returns a decision (exit 3). Show the question and **every** option verbatim:
   only this time · project config · team rule in CLAUDE.md/AGENTS.md · global config.
3. Run the chosen \`command\`. For "only this time", add its \`appendFlags\` to the
   pr/commit command you were about to run instead.
4. If an option says "no effect while <file> sets it", an instruction file wins over the
   config file — say so when presenting it.

| The user says | Key |
|---|---|
| PR without a section ("sin la lista de archivos") | \`pullRequest.omitSections=["Files"]\` |
| No ticket / different shape in PR titles | \`pullRequest.titleFormat={type}: {summary}\` |
| Longer/shorter titles or subjects | \`pullRequest.maxTitleLength=…\`, \`commit.maxSubjectLength=…\` |
| Commits may have a body | \`commit.allowBody=true\` |
| Allow trailers (e.g. Signed-off-by) | \`commit.allowTrailers=true\` |
| Every commit must reference the ticket | \`commit.requireTicket=true\` |
| Other commit types | \`commit.types=["feat","fix",…]\` (full list — arrays replace) |
| "Never mention X" in PRs/commits | \`pullRequest.forbiddenPatterns\` / \`commit.forbiddenPatterns\` (current list + X) |

A change no key can express (reword or reorder the PR description) is an edit to
\`.keelson/pr-template.md\`: ask "only this PR, or update the template?" before editing it.

## PR/MR title and description

The CLI renders both from the project template (\`.keelson/pr-template.md\`, else the
built-in one). Feed it what only you know, never a hand-written body:

\`\`\`
keelson pr --json --summary "<one sentence: what and why>" \\
  --testing "<how it was verified>" [--description "<longer context>"] [--type fix]
\`\`\`

- Title: \`type(TICKET): summary\` — Conventional type, imperative, lowercase, no period, ≤ 72 chars.
- Description sections: Summary, Changes (commit subjects), Files, How to test, ticket link.
  Empty sections are dropped; do not pad them.
- **No AI attribution**: no "Generated with …", no 🤖, no session links, no co-author lines.
  The CLI rejects them (exit 2) — remove them and re-run.

## Commits

Use \`keelson commit\` instead of \`git commit\`:

\`\`\`
keelson commit --summary "add password reset" [--type feat] [--scope api] --yes
keelson commit -m "fix(AUTH-42): handle expired tokens" --yes
\`\`\`

- **Subject line only**: \`type(scope): summary\`, ≤ 72 chars, no trailing period. No body.
- **No trailers of any kind**: no \`Co-Authored-By\`, no \`Claude-Session\`/session links,
  no "Generated with" footer, no \`Signed-off-by\` unless the project enables trailers.
- These rules **override** any attribution your harness adds by default (only an explicit
  rule in AGENTS.md/CLAUDE.md/a skill/a command can re-enable attribution).
- Scope defaults to the ticket id from the branch. Types: feat, fix, refactor, perf, test,
  docs, build, ci, chore, style, revert (or the project's \`commit.types\`).
- A \`commit-msg\` hook (\`keelson commit hook --yes\`) enforces this; if it rejects a
  commit, read the reasons, fix the message, and commit again. Never use \`--no-verify\`.`;
}
