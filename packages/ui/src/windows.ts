import { createContext, useContext, useLayoutEffect, useRef, useState } from "react";

export const Within = createContext<readonly number[]>([]);
export const Holding = createContext<(() => () => void) | null>(null);

interface Float {
  chain: readonly number[];
  held: () => boolean;
  close: () => void;
}

const floats = new Set<Float>();
let made = 0;
let listening = false;

const away = (): void => {
  for (const one of [...floats]) one.close();
};

export function useWindow(open = true): readonly number[] {
  const outer = useContext(Within);
  const hold = useContext(Holding);
  const [id] = useState(() => ++made);
  const [chain] = useState(() => [...outer, id]);
  useLayoutEffect(() => {
    if (!open) return;
    const release = hold?.();
    for (const one of [...floats]) if (!one.chain.includes(id) && !one.held()) one.close();
    return release;
  }, [open]);
  return chain;
}

export function useFloat(close: () => void): { above: boolean; held: () => boolean; hold: () => () => void } {
  const chain = useContext(Within);
  const outer = useContext(Holding);
  const latest = useRef(close);
  latest.current = close;
  const count = useRef(0);
  const [held] = useState(() => () => count.current > 0);
  const [hold] = useState(() => () => {
    count.current += 1;
    const release = outer?.();
    return () => {
      count.current -= 1;
      release?.();
    };
  });
  useLayoutEffect(() => {
    const one: Float = { chain, held, close: () => latest.current() };
    floats.add(one);
    if (!listening) {
      window.addEventListener("hashchange", away);
      listening = true;
    }
    return () => void floats.delete(one);
  }, [chain, held]);
  return { above: chain.length > 0, held, hold };
}
