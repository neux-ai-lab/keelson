// Stack workflow plans (§24, §25, §26, §27, §28, §29, §36).
import type { ChangeRequest, Stack } from "@/core/models.ts";
import { orderStack } from "@/core/graph/stacks.ts";
import { nextInStack, prevInStack } from "@/core/graph/dependencies.ts";
import { planParentMergedTransitions, formatPlan } from "@/core/policies/safety.ts";

export interface StackPushPlan {
  orderedBranches: string[];
  toPush: string[];
  toCreate: { head: string; base: string }[];
  skipped: string[];
}

/** Every branch is pushed in stack order: the push is idempotent, so a local-only
 *  check would just skip work git already handles. */
export function planStackPush(stack: Stack, localBranches: string[], existingCRs: ChangeRequest[]): StackPushPlan {
  void localBranches;
  // A merged/closed item's branch is usually deleted on the remote; pushing it
  // again would resurrect it.
  const live = stack.items.filter((i) => i.status !== "merged" && i.status !== "closed");
  const orderedBranches = live.map((i) => i.branch);
  const crHeads = new Set(existingCRs.map((c) => c.head));
  const toCreate: { head: string; base: string }[] = [];
  const skipped: string[] = [];
  for (const item of live) {
    if (!crHeads.has(item.branch)) toCreate.push({ head: item.branch, base: item.base });
    else skipped.push(item.branch);
  }
  return { orderedBranches, toPush: orderedBranches, toCreate, skipped };
}

export function planStackUpdate(stack: Stack): { transitions: ReturnType<typeof planParentMergedTransitions>; text: string } {
  const transitions = planParentMergedTransitions(stack);
  return { transitions, text: formatPlan(transitions) };
}

export function stackNext(stack: Stack, currentCR: string, all: ChangeRequest[]): { current: ChangeRequest | null; next: ChangeRequest | null } {
  const ordered = orderStack(all, stack.base).map((c) => c.id);
  const nid = nextInStack(ordered, currentCR);
  const byId = new Map(all.map((c) => [c.id, c]));
  return { current: byId.get(currentCR) ?? null, next: nid ? (byId.get(nid) ?? null) : null };
}

export function stackPrev(stack: Stack, currentCR: string, all: ChangeRequest[]): { current: ChangeRequest | null; prev: ChangeRequest | null } {
  const ordered = orderStack(all, stack.base).map((c) => c.id);
  const pid = prevInStack(ordered, currentCR);
  const byId = new Map(all.map((c) => [c.id, c]));
  return { current: byId.get(currentCR) ?? null, prev: pid ? (byId.get(pid) ?? null) : null };
}

export function formatNext(opts: { current: ChangeRequest | null; next: ChangeRequest | null }): string {
  if (!opts.current) return "No current PR in stack.";
  if (!opts.next) return `Current:\n${opts.current.id} ${opts.current.title}\n\nNo next item — this is the top of the stack.`;
  return [
    "Current:",
    `${opts.current.id} ${opts.current.title}`,
    "",
    "Next:",
    `${opts.next.id} ${opts.next.title}`,
    "",
    `Status:\n${opts.next.state}`,
    "",
    "Dependency:",
    `${opts.next.id} depends on ${opts.current.id}`,
  ].join("\n");
}

export function formatPrev(opts: { current: ChangeRequest | null; prev: ChangeRequest | null }): string {
  if (!opts.current) return "No current PR in stack.";
  if (!opts.prev) return `Current:\n${opts.current.id} ${opts.current.title}\n\nNo previous item — this is the bottom of the stack.`;
  return ["Current:", `${opts.current.id} ${opts.current.title}`, "", "Previous:", `${opts.prev.id} ${opts.prev.title}`].join("\n");
}
