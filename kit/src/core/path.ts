// Dotted-path helpers shared by setVar, scenarios and trace expectations.
// Paths: "player.x", "enemies.0.hp", "enemies[0].hp", "enemies.length",
// plus helpers "count(enemies)" and "count(entities, type=coin)".

export function splitPath(path: string): string[] {
  const norm = path.trim().replace(/\[(\d+)\]/g, ".$1");
  if (!norm) return [];
  const parts = norm.split(".");
  if (parts.some((p) => p === "")) throw new Error(`bad path "${path}": empty segment. Use dots like player.x or enemies.0.hp`);
  return parts;
}

export interface PathHit {
  found: boolean;
  value: unknown;
  /** Deepest prefix that existed, for error messages. */
  missingAt?: string;
}

export function getPath(obj: unknown, path: string): PathHit {
  let cur: any = obj;
  const parts = splitPath(path);
  for (let i = 0; i < parts.length; i++) {
    const k = parts[i]!;
    if (cur === null || cur === undefined || typeof cur !== "object" || !(k in cur)) {
      return { found: false, value: undefined, missingAt: parts.slice(0, i + 1).join(".") };
    }
    cur = cur[k];
  }
  return { found: true, value: cur };
}

/** Resolve a path or a count() helper. */
export function resolvePath(obj: unknown, expr: string): PathHit {
  const m = /^count\(\s*([^,)]+?)\s*(?:,\s*([^=)]+?)\s*=\s*([^)]*?)\s*)?\)$/.exec(expr.trim());
  if (!m) return getPath(obj, expr);
  const hit = getPath(obj, m[1]!);
  if (!hit.found) return hit;
  const v = hit.value;
  let items: unknown[];
  if (Array.isArray(v)) items = v;
  else if (v && typeof v === "object") items = Object.values(v);
  else return { found: true, value: 0 };
  if (m[2] !== undefined) {
    const key = m[2];
    const want = m[3] ?? "";
    items = items.filter((it) => {
      const h = getPath(it, key);
      return h.found && String(h.value) === want;
    });
  }
  return { found: true, value: items.length };
}

/** Set a dotted path on obj; intermediate objects/arrays must exist. Returns the previous value. */
export function setPath(obj: unknown, path: string, value: unknown): unknown {
  const parts = splitPath(path);
  if (parts.length === 0) throw new Error("setVar needs a non-empty path like player.hp");
  let cur: any = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i]!;
    if (cur === null || typeof cur !== "object" || !(k in cur) || cur[k] === null || typeof cur[k] !== "object") {
      throw new Error(`setVar: "${parts.slice(0, i + 1).join(".")}" does not exist or is not an object (path ${path}). Check getState() for the right path.`);
    }
    cur = cur[k];
  }
  const last = parts[parts.length - 1]!;
  const prev = cur[last];
  cur[last] = value;
  return prev;
}
