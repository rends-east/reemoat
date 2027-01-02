import type { ReactNode } from "react";
import { Icon } from "./Icon.js";
import type { IconType } from "./Button.js";
import { menuRow } from "./menuRow.js";

export interface Nothing {
  note: string;
  act?: { icon: IconType; label: string; onPress: () => void } | undefined;
}

export function MenuNothing({ note, act }: Nothing): ReactNode {
  return (
    <div data-nothing className="flex flex-col">
      <p role="status" className="px-2 py-1 text-2xs font-semibold text-faint">{note}</p>
      {act !== undefined && (
        <button type="button" data-row="" onClick={act.onPress} className={`${menuRow("center")} text-fg hover:bg-hover focus-visible:bg-hover`}>
          <Icon as={act.icon} size={14} />
          <span className="min-w-0 flex-1 truncate">{act.label}</span>
        </button>
      )}
    </div>
  );
}
