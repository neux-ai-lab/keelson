// Dependency helpers (§2, §16).
import type { ChangeRequest, Dependency } from "@/core/models.ts";

export function parentsOf(id: string, deps: Dependency[]): string[] {
  return deps.filter((d) => d.from === id && d.kind === "depends_on").map((d) => d.to);
}

export function childrenOf(id: string, deps: Dependency[]): string[] {
  return deps.filter((d) => d.from === id && d.kind === "blocks").map((d) => d.to);
}

export function nextInStack(orderedIds: string[], currentId: string): string | null {
  const index = orderedIds.indexOf(currentId);
  if (index === -1) return null;
  return orderedIds[index + 1] ?? null;
}

export function prevInStack(orderedIds: string[], currentId: string): string | null {
  const index = orderedIds.indexOf(currentId);
  if (index <= 0) return null;
  return orderedIds[index - 1] ?? null;
}

export function describeDependency(cr: ChangeRequest, deps: Dependency[]): string {
  const parents = parentsOf(cr.id, deps);
  if (parents.length === 0) return `${cr.id} targets ${cr.base} (stack root)`;
  return `${cr.id} depends on ${parents.join(", ")}`;
}
