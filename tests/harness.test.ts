import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { detectHarnesses } from "@/core/discovery/harness.ts";

let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "tf-harness-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

function touch(rel: string, content: string | null = null) {
  const full = join(dir, rel);
  if (content === null) { mkdirSync(full, { recursive: true }); return; }
  mkdirSync(join(full, ".."), { recursive: true });
  writeFileSync(full, content);
}

const touchDir = (rel: string) => touch(rel, null);

describe("harness detection (spec §3, §44)", () => {
  test("detects Codex via .codex/ + AGENTS.md", () => {
    touchDir(".codex"); touch("AGENTS.md", "# agents");
    const d = detectHarnesses(dir);
    const codex = d.find((x) => x.name === "codex");
    expect(codex).toBeDefined();
    expect(codex!.confidence).toBeGreaterThan(0.5);
    expect(codex!.evidence).toContain(".codex/");
  });
  test("detects Claude Code via .claude/ + CLAUDE.md", () => {
    touchDir(".claude"); touch("CLAUDE.md", "x");
    const d = detectHarnesses(dir);
    expect(d.find((x) => x.name === "claude-code")).toBeDefined();
  });
  test("detects OpenCode via opencode.json", () => {
    touch("opencode.json", "{}");
    const d = detectHarnesses(dir);
    expect(d.find((x) => x.name === "opencode")).toBeDefined();
  });
  test("detects Cursor via .cursor/rules", () => {
    touchDir(".cursor"); touchDir(".cursor/rules");
    const d = detectHarnesses(dir);
    expect(d.find((x) => x.name === "cursor")).toBeDefined();
  });
  test("detects Gemini via .gemini/", () => {
    touchDir(".gemini");
    const d = detectHarnesses(dir);
    expect(d.find((x) => x.name === "gemini")).toBeDefined();
  });
  test("multiple harnesses (Scenario E)", () => {
    touchDir(".codex"); touchDir(".claude"); touchDir(".opencode");
    const d = detectHarnesses(dir);
    const names = d.map((x) => x.name);
    expect(names).toContain("codex");
    expect(names).toContain("claude-code");
    expect(names).toContain("opencode");
  });
  test("empty dir → no harnesses", () => {
    expect(detectHarnesses(dir)).toEqual([]);
  });
  test("returns confidence + evidence shape", () => {
    touchDir(".codex");
    const [d] = detectHarnesses(dir);
    expect(d!.confidence).toBeGreaterThan(0);
    expect(d!.confidence).toBeLessThanOrEqual(1);
    expect(Array.isArray(d!.evidence)).toBe(true);
  });
});
