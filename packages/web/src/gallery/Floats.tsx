import type { ReactNode } from "react";
import { Button, Float, Stack, Text } from "@reemoat/ui";

export const title = "What floats";

const LINES = Array.from({ length: 14 }, (_, at) => `Line ${at + 1} of what scrolls beneath`);

function Scroller({ name, glued }: { name: string; glued: boolean }): ReactNode {
  return (
    <Stack gap="xs">
      <Text role="caption" tone={glued ? "danger" : "brand"}>{name}</Text>
      <div className="relative h-64 overflow-y-auto rounded-lg bg-page px-bar-4 pb-4 pt-4 [--pane-pad:1rem] [scroll-padding-bottom:5.75rem]" tabIndex={0} aria-label={name}>
        <Stack gap="s">
          {LINES.map((line) => <div key={line} className="rounded-sheet bg-surface px-4 py-3 text-sm">{line}</div>)}
          {glued ? (
            <div className="sticky bottom-0 -mx-4 border-t border-edge bg-page px-4 py-2"><Button kind="primary" wide>Save</Button></div>
          ) : (
            <Float><Button kind="primary" wide>Save</Button></Float>
          )}
        </Stack>
      </div>
    </Stack>
  );
}

/** A shape that stays while the rest scrolls floats, it is not glued. Scroll both and look at the foot of each. */
export default function Floats(): ReactNode {
  return (
    <Stack gap="m">
      <Stack gap="2xs">
        <Text role="small" tone="muted">16 to the edge it stands at (or the safe area), 16 of fade into its ground above it, no line and no shadow, no strip of content under it, nothing jumps between afloat and at rest, and the scroller keeps room so that nothing hides beneath it.</Text>
        <Text role="small" tone="muted">A frame is not a shape: a page header, a panel head, a table's head and a status line run from edge to edge, stand at the edge and have a hairline.</Text>
      </Stack>
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        <Scroller name="Floating" glued={false} />
        <Scroller name="Glued" glued />
      </div>
    </Stack>
  );
}
