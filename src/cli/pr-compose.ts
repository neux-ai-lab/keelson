// Composing the PR/MR title and description for `pr`/`mr` and `stack push`.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { flag } from "@/cli/args.ts";
import { PROJECT_PR_TEMPLATE } from "@/core/config/conventions.ts";
import type { ProjectConfig } from "@/core/config/schema.ts";
import type { Ticket } from "@/core/models.ts";
import { inferSummary, inferType, normalizeSummary } from "@/core/workflow/message-format.ts";
import type { PRLint } from "@/core/workflow/pr-template.ts";
import { DEFAULT_PR_TEMPLATE, lintPR, prRules, renderPRBody, renderPRTitle } from "@/core/workflow/pr-template.ts";
import { commitRules } from "@/core/workflow/commit-message.ts";

export { PROJECT_PR_TEMPLATE };

/** Flags `pr`/`mr` accept to shape the title and description. */
export const PR_TEXT_FLAGS = ["--title", "--summary", "--description", "--testing", "--type"];

export interface PRTextFlags {
  title?: string;
  summary?: string;
  description?: string;
  testing?: string;
  type?: string;
}

export function readPRTextFlags(rest: string[]): PRTextFlags {
  return {
    title: flag(rest, "--title"),
    summary: flag(rest, "--summary"),
    description: flag(rest, "--description"),
    testing: flag(rest, "--testing"),
    type: flag(rest, "--type"),
  };
}

/**
 * The template text and where it came from. Host templates (`.github/…`) are not
 * used automatically: they are prose for humans to fill in, without the tokens
 * this renderer fills, and would come out as an empty form.
 */
export function loadPRTemplate(cwd: string, config: ProjectConfig): { text: string; source: string } {
  const configured = config.pullRequest?.template;
  for (const rel of [configured, PROJECT_PR_TEMPLATE]) {
    if (!rel) continue;
    const path = join(cwd, rel);
    if (existsSync(path)) return { text: readFileSync(path, "utf8"), source: rel };
  }
  return { text: DEFAULT_PR_TEMPLATE, source: "built-in" };
}

export interface ComposedPR {
  title: string;
  body: string;
  lint: PRLint;
  templateSource: string;
}

export function composePR(opts: {
  cwd: string;
  config: ProjectConfig;
  branch: string;
  ticket: Ticket | null;
  linkLine: string | null;
  base: string;
  commits: string[];
  files: string[];
  text: PRTextFlags;
}): ComposedPR {
  const { config, ticket, commits, files, text } = opts;
  const types = commitRules(config.commit).types;
  const type = text.type ?? inferType({ branch: opts.branch, commits, types });
  const summary = text.summary ? normalizeSummary(text.summary) : inferSummary({ ticket, commits, files });
  const content = {
    type, summary, ticket, linkLine: opts.linkLine, base: opts.base, commits, files,
    // The body keeps the agent's sentence as written; only the title is normalized.
    description: text.description ?? text.summary, testing: text.testing,
  };
  const template = loadPRTemplate(opts.cwd, config);
  const title = text.title ?? renderPRTitle(content, prRules(config.pullRequest));
  const body = renderPRBody(content, template.text, prRules(config.pullRequest).omitSections);
  return { title, body, lint: lintPR(title, body, config.pullRequest), templateSource: template.source };
}
