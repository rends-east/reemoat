import type { ReactNode } from "react";

const WORDS = "tap relative inline-flex items-center rounded-capsule px-3 text-sm leading-5 [@media(hover:hover)]:hover:bg-fill [@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:inset-x-0 [@media(pointer:coarse)]:after:-top-2 [@media(pointer:coarse)]:after:-bottom-4 [@media(pointer:coarse)]:after:content-['']";

/** The line under a form's main act, at the right: what destroys, then what leaves, as words. 16 from the act (the column's step), 24 between the words, the last 16 from the edge; it does not float. */
export function FootActs({ danger, cancel }: { danger?: { label: string; onPress: () => void }; cancel?: { label: string; onPress: () => void } }): ReactNode {
  return (
    <div className="flex justify-end">
      {danger !== undefined && <button type="button" onClick={danger.onPress} className={`${WORDS} font-semibold text-danger ${cancel === undefined ? "mr-1" : ""}`}>{danger.label}</button>}
      {cancel !== undefined && <button type="button" onClick={cancel.onPress} className={`${WORDS} mr-1 font-medium text-muted`}>{cancel.label}</button>}
    </div>
  );
}
