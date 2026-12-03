// Commit messages: compose one from parts, or lint one an agent (or a human) wrote.
//
// The default policy is a single Conventional Commits subject line with no body and
// no trailers — which is what keeps harness-added `Co-Authored-By`, session links
// and "Generated with" footers out of the history.
import type { CommitConventions } from "@/core/config/conventions.ts";
import { DEFAULT_COMMIT_CONVENTIONS } from "@/core/config/conventions.ts";
import type { MessageTokens } from "@/core/workflow/message-format.ts";
import { forbiddenLines, parseConventional, renderFormat } from "@/core/workflow/message-format.ts";

export interface CommitLint {
  isValid: boolean;
  errors: string[];
}

type Rules = typeof DEFAULT_COMMIT_CONVENTIONS;

/** A `Key: value` or `Key #value` git trailer line. */
const TRAILER = /^[A-Za-z][A-Za-z0-9-]*(?::\s|\s#)/;
/** Lines git itself strips (`#` comments from the editor template). */
const COMMENT = /^#/;

export function commitRules(config: CommitConventions | undefined): Rules {
  return { ...DEFAULT_COMMIT_CONVENTIONS, ...(config ?? {}) };
}

export function composeCommitSubject(tokens: MessageTokens, config?: CommitConventions): string {
  return renderFormat(commitRules(config).format, tokens);
}

function meaningfulLines(message: string): string[] {
  const lines = message.replace(/\r\n/g, "\n").split("\n").filter((line) => !COMMENT.test(line));
  while (lines.length > 0 && lines[lines.length - 1]?.trim() === "") lines.pop();
  return lines;
}

function subjectErrors(subject: string, rules: Rules): string[] {
  const errors: string[] = [];
  if (!subject.trim()) return ["the subject line is empty"];
  const parsed = parseConventional(subject);
  if (!parsed) errors.push(`subject must look like "type(scope): summary" — got "${subject}"`);
  else if (!rules.types.includes(parsed.type)) errors.push(`type "${parsed.type}" is not one of: ${rules.types.join(", ")}`);
  if (subject.length > rules.maxSubjectLength) {
    errors.push(`subject is ${subject.length} characters; the limit is ${rules.maxSubjectLength}`);
  }
  if (/\.\s*$/.test(subject)) errors.push("subject must not end with a period");
  return errors;
}

export function lintCommitMessage(
  message: string,
  config?: CommitConventions,
  opts: { ticketId?: string } = {},
): CommitLint {
  const rules = commitRules(config);
  const lines = meaningfulLines(message);
  const [subject = "", ...rest] = lines;
  const errors = subjectErrors(subject, rules);
  const body = rest.filter((line) => line.trim() !== "");

  for (const line of forbiddenLines(lines.join("\n"), rules.forbiddenPatterns)) {
    errors.push(`forbidden line (AI attribution or session link): "${line.trim()}"`);
  }
  const trailers = body.filter((line) => TRAILER.test(line.trim()));
  if (!rules.allowTrailers && trailers.length > 0) {
    errors.push(`trailers are not allowed: ${trailers.map((t) => `"${t.trim()}"`).join(", ")}`);
  }
  const prose = body.filter((line) => !TRAILER.test(line.trim()));
  if (!rules.allowBody && prose.length > 0) errors.push("only a subject line is allowed — remove the body");
  if (rules.requireTicket && opts.ticketId && !subject.includes(opts.ticketId)) {
    errors.push(`subject must reference the ticket ${opts.ticketId}`);
  }
  return { isValid: errors.length === 0, errors: [...new Set(errors)] };
}
