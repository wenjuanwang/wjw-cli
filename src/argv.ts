export type ParsedCli = {
  positional: string[];
  flags: Record<string, string | boolean>;
};

export function parseCliArgs(argv: string[]): ParsedCli {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--") {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq !== -1) {
        const key = a.slice(2, eq);
        flags[key] = a.slice(eq + 1);
      } else {
        const key = a.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith("--")) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

export function flagString(flags: Record<string, string | boolean>, key: string): string | undefined {
  const v = flags[key];
  if (v === true || v === undefined) return undefined;
  return String(v);
}

export function flagBool(flags: Record<string, string | boolean>, key: string, defaultValue: boolean): boolean {
  const v = flags[key];
  if (v === undefined) return defaultValue;
  if (v === true) return true;
  if (typeof v === "string") {
    const s = v.toLowerCase();
    if (["1", "true", "yes", "on"].includes(s)) return true;
    if (["0", "false", "no", "off"].includes(s)) return false;
  }
  return defaultValue;
}

export function flagInt(flags: Record<string, string | boolean>, key: string, defaultValue: number): number {
  const raw = flagString(flags, key);
  if (raw === undefined) return defaultValue;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : defaultValue;
}
