// Stack building from PR/MR base↔head relationships (§16, §20, §21). Source of truth: remote state, not cache (§35).
import type { ChangeRequest, Dependency, Stack, StackItem } from "@/core/models.ts";

/**
 * CRs that can take part in a stack: closed-unmerged ones are dropped, and when a
 * branch has both a merged and a live CR (branch reused), the live one wins.
 */
export function stackCandidates(crs: ChangeRequest[]): ChangeRequest[] {
  const byHead = new Map<string, ChangeRequest>();
  for (const cr of crs) {
    if (cr.state === "closed") continue;
    const seen = byHead.get(cr.head);
    if (!seen || (seen.state === "merged" && cr.state !== "merged")) byHead.set(cr.head, cr);
  }
  return [...byHead.values()];
}

export function buildDependencies(crs: ChangeRequest[]): Dependency[] {
  const byHead = new Map(crs.map((c) => [c.head, c]));
  const deps: Dependency[] = [];
  for (const cr of crs) {
    const parent = byHead.get(cr.base);
    if (parent && parent.id !== cr.id) {
      deps.push({ from: cr.id, to: parent.id, kind: "depends_on" });
      deps.push({ from: parent.id, to: cr.id, kind: "blocks" });
    }
  }
  return deps;
}

/** Order CRs from root (base == ultimateBase or base not in heads) down to leaves. */
export function orderStack(crs: ChangeRequest[], ultimateBase = "main"): ChangeRequest[] {
  const byHead = new Map(crs.map((c) => [c.head, c]));
  const byId = new Map(crs.map((c) => [c.id, c]));
  const referenced = new Set(crs.map((c) => c.head));
  const roots = crs.filter((c) => !referenced.has(c.base) || c.base === ultimateBase);
  const ordered: ChangeRequest[] = [];
  const visited = new Set<string>();
  const start = roots.length > 0 ? roots : crs.slice(0, 1);
  const queue: ChangeRequest[] = [...start].sort((a, b) => a.number - b.number);
  // Walk down chains: for each CR, find children whose base == cr.head
  const childrenOf = (head: string) => crs.filter((c) => c.base === head).sort((a, b) => a.number - b.number);
  const visit = (cr: ChangeRequest) => {
    if (visited.has(cr.id)) return;
    visited.add(cr.id);
    ordered.push(cr);
    for (const child of childrenOf(cr.head)) visit(child);
  };
  for (const r of queue) visit(r);
  // Any disconnected CRs
  for (const c of crs) if (!visited.has(c.id)) { visited.add(c.id); ordered.push(c); }
  void byHead; void byId;
  return ordered;
}

export function buildStack(opts: {
  id: string;
  ticketId?: string;
  ticketTitle?: string;
  base?: string;
  crs: ChangeRequest[];
}): Stack {
  const base = opts.base ?? "main";
  const ordered = orderStack(opts.crs, base);
  const items: StackItem[] = ordered.map((c, i) => ({
    order: i + 1,
    branch: c.head,
    changeRequest: c.id,
    status: c.state,
    base: c.base,
  }));
  return {
    id: opts.id,
    ticketId: opts.ticketId,
    ticketTitle: opts.ticketTitle,
    base,
    items,
    dependencies: buildDependencies(opts.crs),
  };
}

/** Appends branches that have no change request yet, in the order given (parents first). */
export function withLocalBranches(stack: Stack, locals: { branch: string; parent: string }[]): Stack {
  const known = new Set(stack.items.map((i) => i.branch));
  const items = [...stack.items];
  for (const local of locals) {
    if (known.has(local.branch)) continue;
    known.add(local.branch);
    items.push({ order: items.length + 1, branch: local.branch, status: "missing", base: local.parent });
  }
  return { ...stack, items };
}

/** Find the stack containing a branch: walk up via base links and down via children. */
export function stackForBranch(all: ChangeRequest[], branch: string, ticketId?: string): ChangeRequest[] {
  if (all.length === 0) return [];
  const byHead = new Map(all.map((c) => [c.head, c]));
  const byBase = new Map<string, ChangeRequest[]>();
  for (const c of all) {
    const arr = byBase.get(c.base) ?? [];
    arr.push(c);
    byBase.set(c.base, arr);
  }
  // Walk up to root
  let root: ChangeRequest | undefined = byHead.get(branch);
  if (!root) {
    // branch without CR: find CRs whose base chain includes it
    const related = all.filter((c) => c.base === branch || c.head === branch);
    return related;
  }
  const seenUp = new Set<string>();
  while (root && !seenUp.has(root.id)) {
    seenUp.add(root.id);
    const parent = byHead.get(root.base);
    if (!parent) break;
    root = parent;
  }
  // Walk down from root collecting connected component
  const out: ChangeRequest[] = [];
  const visit = (cr: ChangeRequest) => {
    if (out.some((o) => o.id === cr.id)) return;
    out.push(cr);
    for (const child of byBase.get(cr.head) ?? []) visit(child);
  };
  if (root) visit(root);
  // The whole connected stack is kept even when a ticket is given: the ticket only
  // annotates it, so it never filters items out.
  void ticketId;
  return orderStack(out);
}
