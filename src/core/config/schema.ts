// Project + global config schema (§8, §9). Single source of truth: .keelson/config.json
// Config files are external data, so the shape is enforced by Zod at the read boundary
// (see `store.ts`) rather than trusted via a type assertion.
import { z } from "zod";
import {
  DEFAULT_COMMIT_CONVENTIONS,
  DEFAULT_PR_CONVENTIONS,
  commitConventionsSchema,
  pullRequestConventionsSchema,
} from "@/core/config/conventions.ts";

export const CONFIG_VERSION = 1;
export const PROJECT_DIR_NAME = ".keelson";
export const PROJECT_CONFIG_FILE = "config.json";
export const STACKS_CACHE_FILE = "stacks.json";
export const GLOBAL_DIR_NAME = ".keelson";

const TRANSPORT_KINDS = ["mcp", "cli", "api"] as const;
const PROVIDER_FAMILIES = ["linear", "jira", "github-issues", "generic"] as const;

export const providerFamilySchema = z.enum(PROVIDER_FAMILIES);

/** Slug-like custom provider id, e.g. `youtrack`. */
const providerIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]*$/, "must be slug-like");

export const transportKindSchema = z.enum(TRANSPORT_KINDS);
export const transportPrioritySchema = z.array(transportKindSchema);

export const modelAliasesSchema = z.record(z.string(), z.record(z.string(), z.string()));

/**
 * User-defined ticket system (spec: "por si se usa otro sistema").
 * `type` reuses a known operation family (default generic = local tracking);
 * the rest tunes DETECTION (MCP keywords, CLI binaries, API env, ticket refs).
 */
export const customProviderSchema = z.object({
  displayName: z.string().optional(),
  type: providerFamilySchema.optional(),
  cli: z.array(z.string()).optional(),
  apiEnv: z.array(z.string()).optional(),
  mcpKeywords: z.array(z.string()).optional(),
  keywords: z.array(z.string()).optional(),
  // Compiled eagerly: an invalid pattern must fail config validation, not detection.
  ticketPattern: z
    .string()
    .refine((p) => {
      try {
        new RegExp(p);
        return true;
      } catch {
        return false;
      }
    }, "is not a valid regex")
    .optional(),
});

export const projectConfigSchema = z.object({
  version: z.literal(CONFIG_VERSION),
  provider: z.string().optional(),
  transport: z.enum(TRANSPORT_KINDS).optional(),
  transportPriority: transportPrioritySchema.optional(),
  customProviders: z.record(providerIdSchema, customProviderSchema).optional(),
  repository: z.object({ host: z.string().optional(), defaultBase: z.string().optional() }).optional(),
  branch: z.object({ format: z.string().optional() }).optional(),
  pullRequest: pullRequestConventionsSchema.optional(),
  commit: commitConventionsSchema.optional(),
  model: z.object({ default: z.string().optional(), aliases: modelAliasesSchema.optional() }).optional(),
  harnesses: z.array(z.string()).optional(),
});

/**
 * A partial config from an instruction file (AGENTS.md, CLAUDE.md, a skill, a command)
 * or `--config` flags. Strict: a misspelled key is an error, not a silent no-op.
 */
export const configLayerSchema = projectConfigSchema.extend({ version: z.literal(CONFIG_VERSION).optional() }).strict();

export type ProviderFamily = z.infer<typeof providerFamilySchema>;
export type TransportKind = z.infer<typeof transportKindSchema>;
export type TransportPriority = z.infer<typeof transportPrioritySchema>;
export type ModelAliases = z.infer<typeof modelAliasesSchema>;
export type CustomProviderDef = z.infer<typeof customProviderSchema>;
export type ProjectConfig = z.infer<typeof projectConfigSchema>;

export const DEFAULT_CONFIG: ProjectConfig = {
  version: CONFIG_VERSION,
  provider: "generic",
  transport: "cli",
  transportPriority: ["mcp", "cli", "api"],
  // No default `host`: a filled-in default would be passed to `detectGitHost` as an
  // explicit override and stop a GitLab remote from ever being detected.
  repository: { defaultBase: "main" },
  branch: { format: "{type}/{ticket}-{slug}" },
  pullRequest: { ...DEFAULT_PR_CONVENTIONS },
  commit: { ...DEFAULT_COMMIT_CONVENTIONS },
  model: { default: "economy", aliases: {} },
};

/** Guards for values arriving as plain strings (env vars, CLI flags, prompts). */
export function isTransportKind(value: unknown): value is TransportKind {
  return transportKindSchema.safeParse(value).success;
}

export function isProviderFamily(value: unknown): value is ProviderFamily {
  return providerFamilySchema.safeParse(value).success;
}

export interface ValidationResult {
  isValid: boolean;
  errors: string[];
}

/** Narrowing parse — returns the typed config, or the reasons it was rejected. */
export function parseProjectConfig(raw: unknown): { config: ProjectConfig; errors: [] } | { config: null; errors: string[] } {
  const result = projectConfigSchema.safeParse(raw);
  if (result.success) return { config: result.data, errors: [] };
  return { config: null, errors: formatIssues(result.error) };
}

export function validateConfig(raw: unknown): ValidationResult {
  const { errors } = parseProjectConfig(raw);
  return { isValid: errors.length === 0, errors };
}

function formatIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.join(".");
    return path ? `${path} ${issue.message}` : issue.message;
  });
}

export function normalizeConfig(raw: Partial<ProjectConfig>): ProjectConfig {
  return {
    version: CONFIG_VERSION,
    provider: raw.provider ?? DEFAULT_CONFIG.provider,
    transport: raw.transport ?? DEFAULT_CONFIG.transport,
    transportPriority: raw.transportPriority ?? [...(DEFAULT_CONFIG.transportPriority ?? [])],
    repository: { ...DEFAULT_CONFIG.repository, ...(raw.repository ?? {}) },
    branch: { ...DEFAULT_CONFIG.branch, ...(raw.branch ?? {}) },
    pullRequest: { ...DEFAULT_CONFIG.pullRequest, ...(raw.pullRequest ?? {}) },
    commit: { ...DEFAULT_CONFIG.commit, ...(raw.commit ?? {}) },
    model: {
      default: raw.model?.default ?? "economy",
      aliases: raw.model?.aliases ?? {},
    },
    ...(raw.harnesses ? { harnesses: raw.harnesses } : {}),
    ...(raw.customProviders ? { customProviders: raw.customProviders } : {}),
  };
}
