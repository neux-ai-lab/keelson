// The natural-language table shown in every generated skill.
//
// Derived from `nl.ts`'s rules rather than hand-written: the previous copy was an
// independent constant and had already drifted (no `mr` row, and a pipe inside a
// table cell that broke the markdown).
import { mappingRows } from "@/core/workflow/nl.ts";

function escapeCell(text: string): string {
  return text.replaceAll("|", "\\|");
}

export function nlTable(): string {
  const rows = mappingRows().map((row) => `| ${escapeCell(row.says)} | \`${escapeCell(row.run)}\` |`);
  return ["| User says | Run |", "|---|---|", ...rows].join("\n");
}
