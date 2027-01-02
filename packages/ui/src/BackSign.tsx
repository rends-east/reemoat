import type { ReactNode } from "react";

export function BackSign({ label = "Back", onPress }: { label?: string; onPress: () => void }): ReactNode {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onPress}
      className="tap relative isolate flex h-7 w-4 shrink-0 items-center justify-center text-muted before:absolute before:-inset-x-2 before:-inset-y-0.5 before:-z-10 before:rounded-full after:absolute after:-inset-x-3.5 after:-inset-y-2 hover:text-fg hover:before:bg-hover active:before:bg-chosen"
    >
      <svg viewBox="4 4 16 16" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
        <path d="m12 19-7-7 7-7M19 12H5" />
      </svg>
    </button>
  );
}
