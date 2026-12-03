// Stack rendering (§23): concise tree + current/parent/next/ticket footer.
import type { Stack } from "@/core/models.ts";

const STATUS_ICON: Record<string, string> = {
  merged: "✓ merged",
  open: "● open",
  draft: "◌ draft",
  closed: "✕ closed",
  missing: "○ missing",
};

/** Index of the item the user is standing on — by CR id first, then by branch. */
function currentIndex(orderedIds: string[], stack: Stack, currentCR?: string, currentBranch?: string): number {
  if (currentCR) return orderedIds.indexOf(currentCR);
  if (currentBranch) return stack.items.findIndex((i) => i.branch === currentBranch);
  return -1;
}

export function renderStack(opts: {
  stack: Stack;
  currentBranch?: string;
  currentCR?: string;
  host?: string;
}): string {
  const { stack, currentBranch, currentCR, host } = opts;
  const title = stack.ticketId
    ? `${stack.ticketId}${stack.ticketTitle ? ` — ${stack.ticketTitle}` : ""}`
    : stack.id;
  const lines: string[] = [title, ""];
  const isMR = host === "gitlab";
  const idLabel = (id: string) => (isMR && id.startsWith("#") ? "!" + id.slice(1) : id);

  if (stack.items.length === 0) {
    lines.push("(empty stack)");
  } else {
    lines.push(stack.base);
    stack.items.forEach((item, depth) => {
      const short = item.branch.split("/").pop() ?? item.branch;
      const icon = STATUS_ICON[String(item.status)] ?? String(item.status);
      const marker = currentBranch === item.branch || currentCR === item.changeRequest ? " ← current" : "";
      const pad = "    ".repeat(depth) + "└── ";
      lines.push(`${pad}${item.changeRequest ? idLabel(item.changeRequest) + " " : ""}${short}  ${icon}${marker}`);
    });
  }
  lines.push("");
  // Footer
  const orderedIds = stack.items.map((i) => i.changeRequest ?? i.branch);
  const curIdx = currentIndex(orderedIds, stack, currentCR, currentBranch);
  const parent = curIdx > 0 ? orderedIds[curIdx - 1] : null;
  const next = curIdx >= 0 && curIdx < orderedIds.length - 1 ? orderedIds[curIdx + 1] : null;
  if (currentBranch) lines.push(`Current branch:\n${currentBranch}\n`);
  if (currentCR) lines.push(`Current ${isMR ? "MR" : "PR"}:\n${idLabel(currentCR)}\n`);
  if (parent) lines.push(`Parent:\n${idLabel(parent)}\n`);
  if (next) lines.push(`Next:\n${idLabel(next)}\n`);
  if (stack.ticketId) lines.push(`Ticket:\n${stack.ticketId}`);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
