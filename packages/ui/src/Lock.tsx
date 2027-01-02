import { createContext, useContext, useId, type ReactNode } from "react";

const Words = createContext<string | undefined>(undefined);
const Held = createContext<string | undefined>(undefined);

const LOCKED = "cursor-default text-locked! [&_.text-fg]:text-locked! [&_.text-muted]:text-locked! [&_.text-faint]:text-locked! [&_input]:text-locked! [&_textarea]:text-locked! [&_::placeholder]:text-locked! [&_:disabled]:pointer-events-none [&_:disabled]:cursor-default [&_:disabled]:text-locked!";

export const useLockId = (): string | undefined => useContext(Held);

export function LockAll({ words, children }: { words: string | undefined; children: ReactNode }): ReactNode {
  return <Words value={words}>{children}</Words>;
}

export interface RowLock {
  on: boolean;
  attrs: { title?: string; "data-locked"?: "" };
  look: string;
  ink: string;
  note: ReactNode;
  hold: (row: ReactNode) => ReactNode;
}

export function useRowLock(own?: string): RowLock {
  const held = useContext(Words);
  const id = useId();
  const words = own ?? held;
  if (words === undefined) return { on: false, attrs: {}, look: "", ink: "", note: null, hold: (row) => row };
  return { on: true, attrs: { title: words, "data-locked": "" }, look: LOCKED, ink: "text-locked!", note: <span id={id} className="sr-only">{words}</span>, hold: (row) => <Held value={id}>{row}</Held> };
}

export function Locked({ words, children }: { words: string | undefined; children: ReactNode }): ReactNode {
  const lock = useRowLock(words);
  if (!lock.on) return children;
  return lock.hold(
    <div {...lock.attrs} className={`min-w-0 ${lock.look}`}>
      {children}
      {lock.note}
    </div>,
  );
}
