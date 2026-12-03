import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ProjectConfig } from "@/core/config/schema.ts";
import {
  DEFAULT_CONFIG,
  GLOBAL_DIR_NAME,
  PROJECT_CONFIG_FILE,
  PROJECT_DIR_NAME,
  STACKS_CACHE_FILE,
  normalizeConfig,
  parseProjectConfig,
} from "@/core/config/schema.ts";

export function projectDir(cwd: string): string {
  return join(cwd, PROJECT_DIR_NAME);
}

export function projectConfigPath(cwd: string): string {
  return join(projectDir(cwd), PROJECT_CONFIG_FILE);
}

export function stacksCachePath(cwd: string): string {
  return join(projectDir(cwd), STACKS_CACHE_FILE);
}

export function globalDir(): string {
  return join(homedir(), GLOBAL_DIR_NAME);
}

export function globalConfigPath(): string {
  return join(globalDir(), PROJECT_CONFIG_FILE);
}

export interface LoadedProjectConfig {
  config: ProjectConfig | null;
  /** As written on disk, without defaults — what precedence merging needs. */
  raw: ProjectConfig | null;
  path: string;
  isValid: boolean;
  errors: string[];
}

export function loadProjectConfig(cwd: string): LoadedProjectConfig {
  const path = projectConfigPath(cwd);
  if (!existsSync(path)) return { config: null, raw: null, path, isValid: false, errors: ["not found"] };
  try {
    const { config, errors } = parseProjectConfig(JSON.parse(readFileSync(path, "utf8")));
    if (!config) return { config: null, raw: null, path, isValid: false, errors };
    return { config: normalizeConfig(config), raw: config, path, isValid: true, errors: [] };
  } catch (e) {
    return { config: null, raw: null, path, isValid: false, errors: [`parse error: ${(e as Error).message}`] };
  }
}

/** Raw (no defaults filled in), so it can be layered under the project config. */
export function loadGlobalConfig(): ProjectConfig | null {
  const p = globalConfigPath();
  if (!existsSync(p)) return null;
  try {
    const { config } = parseProjectConfig(JSON.parse(readFileSync(p, "utf8")));
    return config ?? null;
  } catch {
    return null;
  }
}

export function saveProjectConfig(cwd: string, config: ProjectConfig): string {
  const dir = projectDir(cwd);
  mkdirSync(dir, { recursive: true });
  const p = projectConfigPath(cwd);
  writeFileSync(p, JSON.stringify(config, null, 2) + "\n");
  return p;
}

export function saveGlobalConfig(config: ProjectConfig): string {
  mkdirSync(globalDir(), { recursive: true });
  const p = globalConfigPath();
  writeFileSync(p, JSON.stringify(config, null, 2) + "\n");
  return p;
}

export function defaultConfig(): ProjectConfig {
  return normalizeConfig({ ...DEFAULT_CONFIG });
}
