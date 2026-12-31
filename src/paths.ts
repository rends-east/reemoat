import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve, sep } from "node:path";

export function expandHome(value: string): string {
  if (value === "~") return homedir();
  if (value.startsWith(`~${sep}`) || value.startsWith("~/")) return join(homedir(), value.slice(2));
  return value;
}

export function resolveStateRoot(spec: string | undefined): string {
  const raw = (spec ?? "").trim();
  if (raw.length === 0) return join(homedir(), ".reemoat");
  const expanded = expandHome(raw);
  if (!isAbsolute(expanded)) {
    throw new Error(`REEMOAT_HOME must be an absolute path, got "${raw}"`);
  }
  if (resolve(expanded) === resolve(homedir())) {
    throw new Error(`REEMOAT_HOME may not be your home directory itself, got "${raw}"`);
  }
  return expanded;
}

export function resolved(value: string): string {
  try {
    return realpathSync(value);
  } catch {
    return value;
  }
}

export function containedInResolved(path: string, root: string): boolean {
  return path !== root && path.startsWith(root.endsWith(sep) ? root : root + sep);
}

export function atOrUnderResolved(path: string, root: string): boolean {
  return path === root || containedInResolved(path, root);
}

export function containedIn(path: string, root: string): boolean {
  return containedInResolved(resolved(path), resolved(root));
}

export function atOrUnder(path: string, root: string): boolean {
  return atOrUnderResolved(resolved(path), resolved(root));
}

