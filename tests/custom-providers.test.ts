import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { CustomProviderDef } from "@/core/config/schema.ts";
import { normalizeConfig, validateConfig } from "@/core/config/schema.ts";
import { detectProviders } from "@/core/discovery/provider.ts";
import { detectTransports, methodTable } from "@/core/discovery/transport.ts";
import { cliCandidates, probeMcpConfigs } from "@/core/discovery/existing.ts";
import { getTicketProvider, listProviders } from "@/providers/types.ts";

let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "tf-custom-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

const YT: Record<string, CustomProviderDef> = {
  youtrack: {
    displayName: "YouTrack",
    type: "generic",
    cli: ["yt"],
    apiEnv: ["YOUTRACK_TOKEN"],
    mcpKeywords: ["youtrack"],
    keywords: ["youtrack"],
    ticketPattern: "\\b(YT-\\d+)\\b",
  },
};

describe("customProviders schema", () => {
  test("valid custom provider passes", () => {
    expect(validateConfig({ version: 1, customProviders: YT }).isValid).toBe(true);
  });
  test("bad id rejected", () => {
    expect(validateConfig({ version: 1, customProviders: { "Bad ID!": {} } }).isValid).toBe(false);
  });
  test("bad type rejected", () => {
    expect(validateConfig({ version: 1, customProviders: { yt: { type: "trello" } } }).isValid).toBe(false);
  });
  test("bad ticketPattern rejected", () => {
    expect(validateConfig({ version: 1, customProviders: { yt: { ticketPattern: "(unclosed" } } }).isValid).toBe(false);
  });
  test("normalizeConfig preserves customProviders", () => {
    const c = normalizeConfig({ customProviders: YT });
    expect(c.customProviders?.["youtrack"]?.displayName).toBe("YouTrack");
  });
});

describe("custom provider detection", () => {
  test("keyword in README + config scores youtrack", () => {
    writeFileSync(join(dir, "README.md"), "We track work in youtrack tasks.");
    const r = detectProviders({ cwd: dir, mcpAvailable: [], configProvider: "youtrack", custom: YT });
    const yt = r.find((d) => d.name === "youtrack");
    expect(yt).toBeDefined();
    expect(yt!.confidence).toBeGreaterThanOrEqual(0.5);
    expect(yt!.evidence.join(" ")).toContain("youtrack");
  });
  test("custom MCP keyword detected from .mcp.json", () => {
    writeFileSync(join(dir, ".mcp.json"), JSON.stringify({ mcpServers: { yt: { command: "youtrack-mcp" } } }));
    const r = probeMcpConfigs(dir, dir, {}, YT);
    expect(r.providers).toContain("youtrack");
  });
  test("custom CLI candidates merge first", () => {
    expect(cliCandidates("youtrack", YT)).toEqual(["yt"]);
  });
  test("transport detection uses custom cliBins + apiEnv", () => {
    const r = detectTransports({
      provider: "youtrack",
      mcpAvailable: [],
      cliBins: { youtrack: ["yt"] },
      custom: YT,
      env: { YOUTRACK_TOKEN: "x" },
    });
    expect(r.find((t) => t.name === "cli")?.evidence.join(" ")).toContain("yt");
    expect(r.find((t) => t.name === "api")?.confidence).toBe(0.85);
  });
  test("methodTable hint names the custom CLI", () => {
    const rows = methodTable("youtrack", [], {}, YT);
    expect(rows.find((x) => x.method === "cli")!.hint).toContain("yt");
    expect(rows.find((x) => x.method === "api")!.evidence).toContain("YOUTRACK_TOKEN");
  });
});

describe("custom provider registry fallback", () => {
  test("unknown id gets a working local adapter", async () => {
    const p = getTicketProvider("youtrack");
    expect(p).not.toBeNull();
    const t = await p!.create({ title: "hello" });
    expect(t.provider).toBe("youtrack");
    expect((await p!.search("hello")).length).toBe(1);
  });
  test("listProviders merges builtin + custom, marks current elsewhere", () => {
    const rows = listProviders({ youtrack: { displayName: "YouTrack" } });
    expect(rows.some((r) => r.id === "linear" && r.isBuiltin)).toBe(true);
    const yt = rows.find((r) => r.id === "youtrack")!;
    expect(yt.isBuiltin).toBe(false);
    expect(yt.displayName).toBe("YouTrack");
  });
});
