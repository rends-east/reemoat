import type { ReactNode } from "react";

const WORDS = "tap relative inline-flex items-center rounded-capsule px-3 text-sm leading-5 [@media(hover:hover)]:hover:bg-hover [@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:inset-x-0 [@media(pointer:coarse)]:after:-top-2 [@media(pointer:coarse)]:after:-bottom-4 [@media(pointer:coarse)]:after:content-['']";

export function FootActs({ danger, cancel }: { danger?: { label: string; onPress: () => void }; cancel?: { label: string; onPress: () => void } }): ReactNode {
  return (
    <div data-acts="" className="flex min-h-5 justify-end">
      {danger !== undefined && <button type="button" onClick={danger.onPress} className={`${WORDS} font-semibold text-danger ${cancel === undefined ? "mr-1" : ""}`}>{danger.label}</button>}
      {cancel !== undefined && <button type="button" onClick={cancel.onPress} className={`${WORDS} mr-1 font-medium text-muted`}>{cancel.label}</button>}
    </div>
  );
}
