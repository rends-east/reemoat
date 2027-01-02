import { TieKid, TieKids, TieNode, TieSlot } from "@reemoat/ui";
import { Fragment, type ReactNode } from "react";
import { brothers, type TieRow } from "./tie";

export interface KidSlot {
  id: string;
  after: boolean;
}

export function slotAmong(rows: readonly TieRow[], id: string, index: number): KidSlot | null {
  const kin = brothers(rows, id) ?? [];
  const rest = kin.filter((one) => one.id !== id);
  const next = rest[index] ?? rest.at(-1);
  return next === undefined || kin.findIndex((one) => one.id === id) === index ? null : { id: next.id, after: rest[index] === undefined };
}

interface FamilyProps {
  row: TieRow;
  folded: ReadonlySet<string>;
  slot: KidSlot | null;
  draw: (row: TieRow) => ReactNode;
}

export function Family({ row, folded, slot, draw }: FamilyProps): ReactNode {
  const open = !folded.has(row.task.id);
  const place = (step: 1 | 2, last: boolean): ReactNode => (
    <TieKid of={null} step={step} last={last} born={0}>
      <TieNode family="slot" step={step} card={<TieSlot />} />
    </TieKid>
  );
  return (
    <TieNode family={row.task.id} step={row.step} card={draw(row)} edges={row.kids.length === 0 ? undefined : open ? 0 : Math.min(2, row.kids.length)}>
      {row.kids.length > 0 && (
        <TieKids open={open}>
          {row.kids.map((kid, at) => {
            const step = kid.step === 2 ? 2 : 1;
            const before = slot?.id === kid.task.id && !slot.after;
            const after = slot?.id === kid.task.id && slot.after;
            return (
              <Fragment key={kid.task.id}>
                {before && place(step, false)}
                <TieKid of={kid.task.parentId} step={step} last={at === row.kids.length - 1 && !after} born={kid.task.createdAt}>
                  <Family row={kid} folded={folded} slot={slot} draw={draw} />
                </TieKid>
                {after && place(step, at === row.kids.length - 1)}
              </Fragment>
            );
          })}
        </TieKids>
      )}
    </TieNode>
  );
}
