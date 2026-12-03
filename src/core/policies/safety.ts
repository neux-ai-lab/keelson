// Safety rules (§36, §43). Destructive ops require explicit confirmation and a displayed plan.
import type { Stack } from "@/core/models.ts";

export interface StackTransition {
  changeRequest: string;
  field: "base";
  from: string;
  to: string;
  reason: string;
}

export function planParentMergedTransitions(stack: Stack): StackTransition[] {
  const transitions: StackTransition[] = [];
  const mergedBase = new Map(
    stack.items.filter((i) => i.status === "merged" && i.changeRequest).map((i) => [i.branch, i.base]),
  );
  for (const item of stack.items) {
    // A merged or closed CR cannot (and need not) be retargeted.
    if (item.status === "merged" || item.status === "closed") continue;
    if (!mergedBase.has(item.base)) continue;
    // The merged parent landed in ITS base, not necessarily the stack root: walk up
    // past every merged ancestor to the first live one.
    let target = item.base;
    const seen = new Set<string>();
    while (mergedBase.has(target) && !seen.has(target)) {
      seen.add(target);
      target = mergedBase.get(target) ?? stack.base;
    }
    if (target === item.base) continue;
    transitions.push({
      changeRequest: item.changeRequest ?? item.branch,
      field: "base",
      from: item.base,
      to: target,
      reason: `parent branch ${item.base} merged into ${mergedBase.get(item.base) ?? stack.base}`,
    });
  }
  return transitions;
}

export function formatPlan(transitions: StackTransition[]): string {
  if (transitions.length === 0) return "No changes needed. Stack is up to date.";
  const lines = ["Stack update plan:", ""];
  for (const t of transitions) {
    lines.push(`${t.changeRequest}`);
    lines.push(`base:`);
    lines.push(`${t.from}`);
    lines.push(`→`);
    lines.push(`${t.to}`);
    lines.push(`reason: ${t.reason}`);
    lines.push("");
  }
  lines.push("No changes have been applied.");
  lines.push("");
  lines.push("Apply?");
  return lines.join("\n");
}

export const DESTRUCTIVE_OPS = [
  "delete stack branch",
  "force push",
  "change PR/MR base",
  "rebase multiple branches",
  "close PR/MR",
  "merge PR/MR",
  "remove dependency",
  "rewrite stack",
] as const;

export function requiresConfirmation(op: string): boolean {
  return (DESTRUCTIVE_OPS as readonly string[]).some((d) => op.toLowerCase().includes(d.toLowerCase()));
}
