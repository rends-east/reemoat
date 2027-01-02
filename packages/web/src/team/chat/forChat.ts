import { go, href } from "../route";

const KEY = "reemoat.team.newAgentForChat";
const TRIES = 60;
const EVERY_MS = 50;

export function isForChat(workspace: string): boolean {
  try {
    return window.sessionStorage.getItem(KEY) === workspace;
  } catch {
    return false;
  }
}

export function markForChat(workspace: string): void {
  try {
    window.sessionStorage.setItem(KEY, workspace);
  } catch {}
}

export function forgetForChat(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {}
}

export function focusMessage(tries: number = TRIES): void {
  const box = document.querySelector<HTMLElement>('main [aria-label="Message"]');
  if (box !== null) box.focus();
  if (tries > 0 && (box === null || document.activeElement !== box)) window.setTimeout(() => focusMessage(tries - 1), EVERY_MS);
}

export function landInChat(agentId: string): void {
  forgetForChat();
  go(href.newChat(agentId));
  focusMessage(TRIES);
}
