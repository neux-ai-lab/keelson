// PR/MR title and description from a template.
//
// Every value comes from the actual work (ticket, commits, files) or from text the
// agent passed explicitly (--summary, --testing). A section left empty is dropped
// rather than shipped as a placeholder, so a description never pretends.
import type { PullRequestConventions } from "@/core/config/conventions.ts";
import { DEFAULT_PR_CONVENTIONS } from "@/core/config/conventions.ts";
import type { Ticket } from "@/core/models.ts";
import { forbiddenLines, renderFormat } from "@/core/workflow/message-format.ts";
import { MAX_LISTED_FILES, commitSubject } from "@/core/workflow/work-summary.ts";

/**
 * The ticket link goes first: text after the last heading would belong to that
 * section, and keep an empty "How to test" from being dropped.
 */
export const DEFAULT_PR_TEMPLATE = `{ticket_link}

## Summary
{summary}

## Changes
{commits}

## Files
{files}

## How to test
{testing}
`;

export interface PRContent {
  type: string;
  summary: string;
  ticket: Ticket | null;
  linkLine: string | null;
  base: string;
  commits: string[];
  files: string[];
  /** Agent-written description; falls back to `summary`. */
  description?: string;
  testing?: string;
}

type Rules = typeof DEFAULT_PR_CONVENTIONS & PullRequestConventions;

export function prRules(config: PullRequestConventions | undefined): Rules {
  return { ...DEFAULT_PR_CONVENTIONS, ...(config ?? {}) };
}

export function renderPRTitle(content: PRContent, config?: PullRequestConventions): string {
  return renderFormat(prRules(config).titleFormat, {
    type: content.type,
    ticket: content.ticket?.id,
    summary: content.summary,
  });
}

function bulletList(items: string[]): string {
  const listed = items.slice(0, MAX_LISTED_FILES).map((item) => `- ${item}`);
  const remaining = items.length - MAX_LISTED_FILES;
  if (remaining > 0) listed.push(`- …and ${remaining} more`);
  return listed.join("\n");
}

/** Removes `## Heading` sections whose body rendered empty, or whose heading is omitted. */
function dropSections(markdown: string, omit: string[]): string {
  const omitted = new Set(omit.map((heading) => heading.trim().toLowerCase()));
  const parts = markdown.split(/^(?=#{1,6} )/m);
  const kept = parts.filter((part) => {
    if (!/^#{1,6} /.test(part)) return part.trim() !== "";
    const [heading = "", ...body] = part.split("\n");
    if (omitted.has(heading.replace(/^#{1,6}\s+/, "").trim().toLowerCase())) return false;
    return body.join("\n").trim() !== "";
  });
  return kept.join("").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

export function renderPRBody(content: PRContent, template = DEFAULT_PR_TEMPLATE, omitSections: string[] = []): string {
  const values: Record<string, string> = {
    summary: content.description?.trim() || content.summary,
    ticket: content.ticket?.id ?? "",
    ticket_link: content.linkLine ?? "",
    base: content.base,
    type: content.type,
    commits: bulletList(content.commits.map(commitSubject)),
    files: bulletList(content.files),
    testing: content.testing?.trim() ?? "",
  };
  const filled = template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
  return dropSections(filled, omitSections);
}

export interface PRLint {
  isValid: boolean;
  errors: string[];
}

export function lintPR(title: string, body: string, config?: PullRequestConventions): PRLint {
  const rules = prRules(config);
  const errors: string[] = [];
  if (title.length > rules.maxTitleLength) {
    errors.push(`title is ${title.length} characters; the limit is ${rules.maxTitleLength}`);
  }
  for (const line of forbiddenLines(`${title}\n${body}`, rules.forbiddenPatterns)) {
    errors.push(`forbidden line (AI attribution or session link): "${line.trim()}"`);
  }
  return { isValid: errors.length === 0, errors };
}
