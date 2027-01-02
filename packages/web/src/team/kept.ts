import { useState } from "react";

const held = new Map<string, unknown>();
let turn = 0;

export function forgetKept(): void {
  held.clear();
  turn += 1;
}

export const keptRead = <T>(key: string): T | undefined => held.get(key) as T | undefined;

export function keeper(): <T>(key: string, value: T) => void {
  const asked = turn;
  return (key, value) => {
    if (asked === turn) held.set(key, value);
  };
}

export function useKept<T>(key: string): [T | null, (next: T) => void] {
  const [, again] = useState(0);
  const write = keeper();
  const put = (next: T): void => {
    const same = JSON.stringify(held.get(key)) === JSON.stringify(next);
    write(key, next);
    if (!same) again((n) => n + 1);
  };
  return [keptRead<T>(key) ?? null, put];
}
