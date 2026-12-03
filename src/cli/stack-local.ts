// Local branches that belong on top of a stack but have no PR/MR yet.
//
// The remote graph only knows branches that already have a change request, so a
// freshly created stacked branch is invisible to it. Its parent is recovered from
// git ancestry: the closest stack branch (or the base) it was branched from.
import { sh, shellQuote } from "@/core/shell.ts";
import { mentionsTicketId } from "@/core/policies/duplicates.ts";
import type { ChangeRequest, Stack } from "@/core/models.ts";

export interface LocalStackBranch {
  branch: string;
  parent: string;
}

function commitsBetween(cwd: string, parent: string, branch: string): number | null {
  try {
    sh(`git merge-base --is-ancestor ${shellQuote(parent)} ${shellQuote(branch)}`, { cwd, shouldSilenceStderr: true });
    const raw = sh(`git rev-list --count ${shellQuote(parent)}..${shellQuote(branch)}`, { cwd, shouldSilenceStderr: true });
    return Number(raw.trim());
  } catch {
    return null; // not an ancestor, or the ref does not exist locally
  }
}

function closestParent(cwd: string, branch: string, parents: string[]): string | null {
  let best: { name: string; distance: number } | null = null;
  for (const parent of parents) {
    if (parent === branch) continue;
    const distance = commitsBetween(cwd, parent, branch);
    // 0 commits ahead: nothing to open a PR for yet.
    if (distance === null || distance === 0) continue;
    if (!best || distance < best.distance) best = { name: parent, distance };
  }
  return best?.name ?? null;
}

/**
 * Candidates are the current branch and local branches that mention the stack's
 * ticket; anything with a change request (any state) is already accounted for.
 */
export function localStackBranches(opts: {
  cwd: string;
  stack: Stack;
  localBranches: string[];
  allCRs: ChangeRequest[];
  currentBranch: string;
}): LocalStackBranch[] {
  const { cwd, stack, localBranches, allCRs, currentBranch } = opts;
  const withCR = new Set(allCRs.map((c) => c.head));
  const ticketId = stack.ticketId;
  const candidates = localBranches.filter(
    (b) =>
      b !== stack.base &&
      !withCR.has(b) &&
      (b === currentBranch || (ticketId !== undefined && mentionsTicketId(b, ticketId))),
  );
  const parents = [stack.base, ...stack.items.filter((i) => i.status !== "closed").map((i) => i.branch)];
  const found: LocalStackBranch[] = [];
  // Parents may themselves be new local branches, so resolve in rounds.
  let pending = candidates;
  while (pending.length > 0) {
    const next: string[] = [];
    for (const branch of pending) {
      const parent = closestParent(cwd, branch, [...parents, ...pending.filter((p) => p !== branch)]);
      if (parent && parents.includes(parent)) {
        found.push({ branch, parent });
        parents.push(branch);
      } else if (parent) {
        next.push(branch);
      }
    }
    if (next.length === pending.length) break; // no progress: unresolved chain
    pending = next;
  }
  return found;
}

export interface CreatedStackBranch extends LocalStackBranch {
  error?: string;
}

/** Creates each branch from its parent, in order; an existing branch is left as is. */
export function createStackBranches(cwd: string, units: LocalStackBranch[]): CreatedStackBranch[] {
  return units.map((unit) => {
    try {
      sh(`git branch ${shellQuote(unit.branch)} ${shellQuote(unit.parent)}`, { cwd, shouldSilenceStderr: true });
      return unit;
    } catch (error) {
      const message = error instanceof Error ? error.message.split("\n")[0] ?? "" : String(error);
      return { ...unit, error: message };
    }
  });
}

/** Commits and files a branch adds on top of its parent — what its PR describes. */
export function branchWork(cwd: string, base: string, head: string): { commits: string[]; files: string[] } {
  const lines = (cmd: string): string[] => {
    try {
      return sh(cmd, { cwd, shouldSilenceStderr: true }).split("\n").map((l) => l.trim()).filter(Boolean);
    } catch {
      return [];
    }
  };
  const range = `${shellQuote(base)}..${shellQuote(head)}`;
  return {
    commits: lines(`git log --format=%s ${range}`).slice(0, 20),
    files: lines(`git diff --name-only ${shellQuote(base)}...${shellQuote(head)}`),
  };
}
