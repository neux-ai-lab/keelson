// Shared CLI output helpers, so `init` and `doctor` render the same marks.

/** ✓ selected/available, ○ possible, ✗ unavailable. */
export function availabilityMark(isPrimary: boolean, isSecondary: boolean): string {
  if (isPrimary) return "\u2713";
  return isSecondary ? "\u25cb" : "\u2717";
}
