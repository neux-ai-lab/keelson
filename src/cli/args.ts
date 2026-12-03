// CLI arg parsing shared helpers.
export interface GlobalFlags {
  isJson: boolean;
  model?: string;
  provider?: string;
  transport?: string;
  host?: string;
  cwd: string;
  shouldShowHelp: boolean;
  /** Repeatable `--config key=value` overrides — the highest-priority config layer. */
  configSets: string[];
}

/** Global flags that take a value, mapped to the field they fill. */
const VALUE_FLAGS: Record<string, keyof Pick<GlobalFlags, "model" | "provider" | "transport" | "host" | "cwd">> = {
  "--model": "model",
  "--provider": "provider",
  "--transport": "transport",
  "--host": "host",
  "--cwd": "cwd",
};

export function parseGlobal(argv: string[]): { globals: GlobalFlags; rest: string[] } {
  const globals: GlobalFlags = { isJson: false, cwd: process.cwd(), shouldShowHelp: false, configSets: [] };
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === undefined) continue;
    if (arg === "--json") {
      globals.isJson = true;
      continue;
    }
    if (arg.startsWith("--config=")) {
      globals.configSets.push(arg.slice("--config=".length));
      continue;
    }
    if (arg === "--config" && argv[i + 1] !== undefined) {
      globals.configSets.push(argv[i + 1] ?? "");
      i++;
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      globals.shouldShowHelp = true;
      continue;
    }
    const inline = Object.entries(VALUE_FLAGS).find(([key]) => arg.startsWith(`${key}=`));
    if (inline) {
      const [key, field] = inline;
      globals[field] = arg.slice(key.length + 1);
      continue;
    }
    const next = argv[i + 1];
    const valueKey = VALUE_FLAGS[arg];
    if (valueKey && next !== undefined) {
      globals[valueKey] = next;
      i++;
      continue;
    }
    rest.push(arg);
  }
  return { globals, rest };
}

export function flag(rest: string[], ...names: string[]): string | undefined {
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === undefined) continue;
    for (const name of names) {
      const next = rest[i + 1];
      if (arg === name && next !== undefined && !next.startsWith("--")) return next;
      if (arg.startsWith(`${name}=`)) return arg.slice(name.length + 1);
    }
  }
  return undefined;
}

export function hasFlag(rest: string[], ...names: string[]): boolean {
  return rest.some((a) => names.includes(a));
}

export function out(globals: GlobalFlags, text: string): void {
  process.stdout.write(text.endsWith("\n") ? text : text + "\n");
  void globals;
}

export function outJson(obj: unknown): void {
  process.stdout.write(JSON.stringify(obj, null, 2) + "\n");
}
