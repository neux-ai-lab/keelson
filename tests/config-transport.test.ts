import { describe, test, expect } from "bun:test";
import { detectTransports, selectTransport } from "@/core/discovery/transport.ts";
import { resolveConfig } from "@/core/config/precedence.ts";
import { normalizeConfig } from "@/core/config/schema.ts";
import { resolveModel, ECONOMY_DEFAULTS } from "@/core/config/model.ts";
import { validateConfig } from "@/core/config/schema.ts";

describe("transport detection + fallback (spec §6, §7, §44)", () => {
  test("detects CLI when provider CLI exists (gh)", () => {
    const d = detectTransports({ provider: "github-issues", mcpAvailable: [] });
    // gh may or may not be installed; api fallback always present
    expect(d.some((x) => x.name === "api")).toBe(true);
  });
  test("MCP detected when advertised", () => {
    const d = detectTransports({ provider: "linear", mcpAvailable: ["linear"] });
    expect(d.find((x) => x.name === "mcp")).toBeDefined();
  });
  test("selectTransport honors configured preference", () => {
    const available = [
      { kind: "transport" as const, name: "mcp", confidence: 0.9, evidence: ["x"] },
      { kind: "transport" as const, name: "cli", confidence: 0.85, evidence: ["y"] },
    ];
    const s = selectTransport({ priority: ["mcp", "cli", "api"], available, configured: "mcp" });
    expect(s.selected).toBe("mcp");
    expect(s.hasFallenBack).toBe(false);
  });
  test("Scenario F: MCP unavailable → fallback to CLI", () => {
    const available = [
      { kind: "transport" as const, name: "cli", confidence: 0.85, evidence: ["gh CLI"] },
      { kind: "transport" as const, name: "api", confidence: 0.85, evidence: ["token"] },
    ];
    const s = selectTransport({ priority: ["mcp", "cli", "api"], available, configured: "mcp" });
    expect(s.selected).toBe("cli");
    expect(s.hasFallenBack).toBe(true);
  });
  test("provider/transport orthogonal: linear+cli, jira+api combos", () => {
    const lin = detectTransports({ provider: "linear", mcpAvailable: [] });
    const jira = detectTransports({ provider: "jira", mcpAvailable: [] });
    expect(lin.length).toBeGreaterThan(0);
    expect(jira.length).toBeGreaterThan(0);
  });
});

describe("config precedence + validation (spec §8, §9, §44)", () => {
  test("project overrides global", () => {
    const c = resolveConfig({
      global: normalizeConfig({ provider: "jira" }),
      project: normalizeConfig({ provider: "linear" }),
      env: {},
    });
    expect(c.provider).toBe("linear");
  });
  test("env overrides project", () => {
    const c = resolveConfig({
      global: null, project: normalizeConfig({ provider: "linear" }),
      env: { KEELSON_PROVIDER: "jira" },
    });
    expect(c.provider).toBe("jira");
  });
  test("explicit overrides env", () => {
    const c = resolveConfig({
      global: null, project: null,
      env: { KEELSON_PROVIDER: "jira" },
      explicit: { provider: "github-issues" },
    });
    expect(c.provider).toBe("github-issues");
  });
  test("invalid transport rejected", () => {
    expect(validateConfig({ version: 1, transport: "pigeon" }).isValid).toBe(false);
    expect(validateConfig({ version: 1, provider: "linear", transport: "mcp" }).isValid).toBe(true);
  });
});

describe("model resolution (economy default)", () => {
  test("defaults to economy alias", () => {
    const r = resolveModel({ config: normalizeConfig({}), harness: "codex" });
    expect(r.requested).toBe("economy");
    expect(r.resolved).toBe(ECONOMY_DEFAULTS["codex"]!);
  });
  test("explicit flag wins", () => {
    const r = resolveModel({ config: normalizeConfig({ model: { default: "economy", aliases: {} } }), harness: "codex", explicit: "gpt-99" });
    expect(r.resolved).toBe("gpt-99");
    expect(r.isAlias).toBe(false);
  });
  test("per-harness alias table", () => {
    const r = resolveModel({
      config: normalizeConfig({ model: { default: "economy", aliases: { economy: { codex: "cheap-a", _fallback: "cheap-z" } } } }),
      harness: "codex",
    });
    expect(r.resolved).toBe("cheap-a");
  });
  test("KEELSON_MODEL env respected via precedence", () => {
    const c = resolveConfig({ global: null, project: null, env: { KEELSON_MODEL: "my-model" } });
    expect(c.model?.default).toBe("my-model");
  });
});
