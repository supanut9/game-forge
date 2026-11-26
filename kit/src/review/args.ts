/** Tiny flag parser shared by the review/asset commands. `--k v`, `--k=v`, boolean `--k`, repeatable flags collect into arrays. */

export type FlagKind = "string" | "number" | "boolean" | "list";

export interface Parsed {
  positional: string[];
  flags: Record<string, string | number | boolean | string[] | undefined>;
}

export function parseArgs(args: string[], spec: Record<string, FlagKind>): Parsed {
  const positional: string[] = [];
  const flags: Parsed["flags"] = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === "--") {
      positional.push(...args.slice(i + 1));
      break;
    }
    if (!a.startsWith("--") || a === "--") {
      positional.push(a);
      continue;
    }
    let name = a.slice(2);
    let inline: string | undefined;
    const eq = name.indexOf("=");
    if (eq >= 0) {
      inline = name.slice(eq + 1);
      name = name.slice(0, eq);
    }
    const kind = spec[name];
    if (!kind) throw new Error(`unknown flag --${name}`);
    if (kind === "boolean") {
      flags[name] = inline === undefined ? true : !/^(0|false|no)$/i.test(inline);
      continue;
    }
    let v = inline;
    if (v === undefined) {
      v = args[++i];
      if (v === undefined) throw new Error(`flag --${name} needs a value`);
    }
    if (kind === "number") {
      const n = Number(v);
      if (!Number.isFinite(n)) throw new Error(`flag --${name} needs a number, got "${v}"`);
      flags[name] = n;
    } else if (kind === "list") {
      const prev = (flags[name] as string[] | undefined) ?? [];
      flags[name] = [...prev, ...v.split(",").map((s) => s.trim()).filter(Boolean)];
    } else flags[name] = v;
  }
  return { positional, flags };
}

export function str(p: Parsed, k: string): string | undefined {
  const v = p.flags[k];
  return typeof v === "string" ? v : undefined;
}
export function num(p: Parsed, k: string): number | undefined {
  const v = p.flags[k];
  return typeof v === "number" ? v : undefined;
}
export function bool(p: Parsed, k: string): boolean {
  return p.flags[k] === true;
}
export function list(p: Parsed, k: string): string[] | undefined {
  const v = p.flags[k];
  return Array.isArray(v) ? v : undefined;
}
