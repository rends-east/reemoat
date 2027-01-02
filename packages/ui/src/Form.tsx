import type { FormEvent, ReactNode } from "react";
import { COLUMN_WIDTH } from "./Stack.js";

export function Form({ onSubmit, busy = false, username, width, children }: { onSubmit: () => void; busy?: boolean; username?: string; width?: keyof typeof COLUMN_WIDTH; children: ReactNode }): ReactNode {
  return (
    <form
      className={`flex min-h-0 min-w-0 flex-1 flex-col ${width === undefined ? "" : COLUMN_WIDTH[width]}`}
      aria-busy={busy || undefined}
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (!busy) onSubmit();
      }}
    >
      {username !== undefined && <input type="text" name="username" autoComplete="username" value={username} readOnly tabIndex={-1} aria-hidden="true" className="sr-only" />}
      {children}
    </form>
  );
}
