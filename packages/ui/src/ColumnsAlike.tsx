import { createContext, useCallback, useContext, useId, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { sameNeeds, type Needs } from "./columnNeeds.js";

interface Alike {
  all: Readonly<Record<string, Needs>>;
  tell: (table: string, needs: Needs | null) => void;
}

const Held = createContext<Alike | null>(null);

export function ColumnsAlike({ children }: { children: ReactNode }): ReactNode {
  const [all, setAll] = useState<Readonly<Record<string, Needs>>>({});
  const tell = useCallback((table: string, needs: Needs | null): void => {
    setAll((before) => {
      if (needs === null) {
        const { [table]: gone, ...rest } = before;
        return gone === undefined ? before : rest;
      }
      const old = before[table];
      return old !== undefined && sameNeeds(old, needs) ? before : { ...before, [table]: needs };
    });
  }, []);
  const value = useMemo(() => ({ all, tell }), [all, tell]);
  return <Held.Provider value={value}>{children}</Held.Provider>;
}

export function useAlike(own: Needs): Needs {
  const alike = useContext(Held);
  const id = useId();
  const tell = alike?.tell;
  useLayoutEffect(() => tell?.(id, own), [tell, id, own]);
  useLayoutEffect(() => () => tell?.(id, null), [tell, id]);
  if (alike === null) return own;
  const out: Record<string, number> = { ...own };
  for (const needs of Object.values(alike.all)) for (const [column, width] of Object.entries(needs)) out[column] = Math.max(out[column] ?? 0, width);
  return out;
}
