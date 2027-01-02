import { href } from "../route.js";

const AIM_CHARS = 200;

export const needleOf = (command: string): string => [...(command.split("\n").find((line) => line.trim() !== "") ?? "").trim()].slice(0, AIM_CHARS).join("");

export function runHref(machineId: string, sessionId: string, command: string): string {
  return `${href.session(machineId, sessionId)}?at=${encodeURIComponent(needleOf(command))}`;
}

export function splitAim(part: string): { sessionId: string; at: string | null } {
  const cut = part.indexOf("?at=");
  if (cut === -1) return { sessionId: part, at: null };
  let at: string | null = null;
  try {
    at = decodeURIComponent(part.slice(cut + 4)) || null;
  } catch {}
  return { sessionId: part.slice(0, cut), at };
}

export const aimedAt = <T extends { key: string; text: string }>(said: readonly T[], at: string): string | null => [...said].reverse().find((one) => one.text.includes(at))?.key ?? null;
