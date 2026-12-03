import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { probeMcpConfigs, probeClis, probeExisting, CLI_CANDIDATES } from "@/core/discovery/existing.ts";
import { detectTransports, needsTransportChoice, methodTable } from "@/core/discovery/transport.ts";
import type { Detection } from "@/core/models.ts";

let dir = "";
let OLD_PATH = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tf-existing-"));
  OLD_PATH = process.env["PATH"] ?? "";
});
afterEach(() => {
  process.env["PATH"] = OLD_PATH;
  delete process.env["MCP_SERVERS"];
  rmSync(dir, { recursive: true, force: true });
});

function write(rel: string, content: string) {
  const full = join(dir, rel);
  mkdirSync(join(full, ".."), { recursive: true });
  writeFileSync(full, content);
}

describe("MCP config probing (uses MCPs that exist)", () => {
  test("finds Linear server in .mcp.json", () => {
    write(".mcp.json", JSON.stringify({ mcpServers: { linear: { command: "npx", args: ["mcp-remote", "https://mcp.linear.app/sse"] } } }));
    const r = probeMcpConfigs(dir, dir); // home=dir to avoid scanning real home
    expect(r.providers).toContain("linear");
  });
  test("finds GitHub server in opencode.json", () => {
    write("opencode.json", JSON.stringify({ mcp: { github: { type: "remote", url: "https://api.githubcopilot.com/mcp/" } } }));
    const r = probeMcpConfigs(dir, dir);
    expect(r.providers).toContain("github-issues");
  });
  test("finds Jira/Atlassian in Cursor MCP config", () => {
    write(".cursor/mcp.json", JSON.stringify({ mcpServers: { atlassian: { url: "https://mcp.atlassian.com" } } }));
    const r = probeMcpConfigs(dir, dir);
    expect(r.providers).toContain("jira");
  });
  test("no configs → no providers", () => {
    expect(probeMcpConfigs(dir, dir).providers).toEqual([]);
  });
  test("MCP_SERVERS env still honored", () => {
    process.env["MCP_SERVERS"] = "linear,github";
    const r = probeMcpConfigs(dir, dir);
    expect(r.providers).toContain("linear");
    expect(r.providers).toContain("github-issues");
  });
});

describe("CLI probing (uses CLIs that exist)", () => {
  function fakeBin(name: string): string {
    const bindir = join(dir, "bin");
    mkdirSync(bindir, { recursive: true });
    const full = join(bindir, name);
    writeFileSync(full, `#!/bin/sh\necho "${name} version 9.9.9"\n`);
    chmodSync(full, 0o755);
    return bindir;
  }
  test("finds fake jira CLI with version", () => {
    const bindir = fakeBin("jira");
    const r = probeClis(["jira"], { path: bindir });
    expect(r.bins["jira"]).toContain("jira");
    expect(r.versions["jira"]).toContain("9.9.9");
  });
  test("finds fake acli for jira", () => {
    const bindir = fakeBin("acli");
    const r = probeClis(["jira"], { path: bindir });
    expect(r.bins["jira"]).toContain("acli");
  });
  test("probing an isolated empty dir → empty", () => {
    const empty = join(dir, "empty-path");
    mkdirSync(empty, { recursive: true });
    const r = probeClis(["linear", "jira", "github-issues"], { path: empty });
    expect(r.bins["linear"]).toEqual([]);
    expect(r.bins["jira"]).toEqual([]);
    expect(r.bins["github-issues"]).toEqual([]);
    expect(r.evidence).toEqual([]);
  });
  test("candidates table covers linear/jira(acli)/github", () => {
    expect(CLI_CANDIDATES["linear"]).toContain("linear");
    expect(CLI_CANDIDATES["jira"]).toContain("jira");
    expect(CLI_CANDIDATES["jira"]).toContain("acli");
    expect(CLI_CANDIDATES["jira"]).not.toContain("jcli");
    expect(CLI_CANDIDATES["github-issues"]).toContain("gh");
  });
});

describe("transport detection grounded in probes", () => {
  const d = (name: string, confidence: number): Detection => ({ kind: "transport", name, confidence, evidence: ["test"] });
  test("MCP listed only when server exists", () => {
    expect(detectTransports({ provider: "linear", mcpAvailable: [] }).some((t) => t.name === "mcp")).toBe(false);
    expect(detectTransports({ provider: "linear", mcpAvailable: ["linear"] }).some((t) => t.name === "mcp")).toBe(true);
  });
  test("github MCP key serves github-issues provider", () => {
    expect(detectTransports({ provider: "github-issues", mcpAvailable: ["github"] }).some((t) => t.name === "mcp")).toBe(true);
  });
  test("pre-probed cliBins injected (no PATH dependence)", () => {
    const r = detectTransports({ provider: "jira", mcpAvailable: [], cliBins: { jira: ["jira"] } });
    const cli = r.find((t) => t.name === "cli");
    expect(cli?.evidence.join(" ")).toContain("jira");
  });
  test("needsTransportChoice: fallback / nothing confident / close race → ask", () => {
    expect(needsTransportChoice([d("cli", 0.85)], true)).toBe(true);
    expect(needsTransportChoice([], false)).toBe(true);
    expect(needsTransportChoice([d("api", 0.4)], false)).toBe(true);
    expect(needsTransportChoice([d("mcp", 0.9), d("cli", 0.85)], false)).toBe(true);
    expect(needsTransportChoice([d("mcp", 0.9)], false)).toBe(false);
  });
  test("methodTable marks MCP/CLI/API availability + hints", () => {
    const rows = methodTable("linear", [d("mcp", 0.9)], {});
    const mcp = rows.find((r) => r.method === "mcp")!;
    const cli = rows.find((r) => r.method === "cli")!;
    const api = rows.find((r) => r.method === "api")!;
    expect(mcp.isAvailable).toBe(true);
    expect(cli.isAvailable).toBe(false);
    expect(cli.hint).toContain("linear");
    expect(api.isAvailable).toBe(false);
    expect(api.evidence).toContain("LINEAR_API_KEY");
  });
  // Probes real CLI binaries on this machine, which can exceed the 5s default under load.
  test("probeExisting one-shot shape", () => {
    const r = probeExisting(dir);
    expect(Array.isArray(r.mcpProviders)).toBe(true);
    expect(typeof r.cli.bins).toBe("object");
  }, 20_000);
});
