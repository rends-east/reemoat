import type { ReactNode } from "react";
import { GAP_PX, Text, type Gap } from "@reemoat/ui";

export const title = "Rules";

const STEPS: [Gap, string][] = [
  ["2xs", "icon to text in a button; lines of tags; a label and its field; rows of a dense list; a heading and its rows in a panel"],
  ["xs", "inside compact things (badge, chip, menu row, panel row, table cell); neighbours of one group; a mark and its text"],
  ["s", "the common padding; between paragraphs and fields of a form; a phone's sides; between blocks of a side panel"],
  ["m", "inside large cards and dialogs; between logical groups; the first block under a page's header"],
  ["l", "between large blocks inside one section; a tablet's page sides; between sections on a phone"],
  ["xl", "between sections of a page on a desktop"],
  ["2xl", "between chapters of a long page"],
  ["3xl", "above and below what stands alone on an empty page"],
];

const Box = ({ w = 120, h = 32, r = 10, tone = "bg-raised" }: { w?: number | string; h?: number; r?: number; tone?: string }): ReactNode => (
  <div style={{ width: w, height: h, borderRadius: r }} className={`flex items-center justify-center text-xs text-muted ${tone}`} />
);

function Pair({ name, right, wrong, why }: { name: string; right: ReactNode; wrong: ReactNode; why: string }): ReactNode {
  return (
    <div className="flex flex-col gap-2">
      <Text role="heading">{name}</Text>
      <Text role="small" tone="muted">{why}</Text>
      <div className="flex flex-wrap gap-8">
        <div className="flex flex-col gap-1"><Text role="caption" tone="brand">Right</Text><div className="rounded-sheet bg-surface p-4">{right}</div></div>
        <div className="flex flex-col gap-1"><Text role="caption" tone="danger">Wrong</Text><div className="rounded-sheet bg-surface p-4">{wrong}</div></div>
      </div>
    </div>
  );
}

export default function Rules(): ReactNode {
  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-3">
        <Text role="heading">The scale, at true size</Text>
        {STEPS.map(([name, why]) => (
          <div key={name} className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="w-20 shrink-0 text-sm"><span className="font-mono font-semibold">{name}</span> <span className="text-faint tabular-nums">{GAP_PX[name]}</span></div>
            <div className="w-20 shrink-0"><div style={{ width: GAP_PX[name], height: 16 }} className="bg-brand" /></div>
            <div className="min-w-0 max-[600px]:basis-full"><Text role="small" tone="muted">{why}</Text></div>
          </div>
        ))}
      </div>
      <Pair
        name="Belonging"
        why="The distance to the next block is at least twice the largest one inside it, measured on painted text: an action stands with its own thing."
        right={
          <div className="flex w-64 flex-col" style={{ gap: 16 }}>
            <div className="flex flex-col" style={{ gap: 4 }}><Box w={160} h={12} r={4} /><Box w={64} h={10} r={4} tone="bg-edge" /></div>
            <Box w={120} h={12} r={4} />
          </div>
        }
        wrong={
          <div className="flex w-64 flex-col" style={{ gap: 12 }}>
            <Box w={160} h={12} r={4} />
            <Box w={64} h={10} r={4} tone="bg-edge" />
            <Box w={120} h={12} r={4} />
          </div>
        }
      />
      <Pair
        name="Belonging: a label and its field"
        why="A label is nearer its own field (4) than the next label (16)."
        right={(
          <div className="flex flex-col"><Box w={48} h={8} r={4} tone="bg-edge" /><div style={{ marginTop: 4 }}><Box w={200} /></div><div style={{ marginTop: 16 }}><Box w={48} h={8} r={4} tone="bg-edge" /></div><div style={{ marginTop: 4 }}><Box w={200} /></div></div>
        )}
        wrong={<div className="flex flex-col"><Box w={48} h={8} r={4} tone="bg-edge" /><div style={{ marginTop: 16 }}><Box w={200} /></div><div style={{ marginTop: 4 }}><Box w={48} h={8} r={4} tone="bg-edge" /></div><div style={{ marginTop: 16 }}><Box w={200} /></div></div>}
      />
      <Pair
        name="Equal above and below"
        why="The same distance above and below a thing in a stack."
        right={<div className="flex flex-col" style={{ gap: 16 }}><Box w={200} /><Box w={200} tone="bg-edge" /><Box w={200} /></div>}
        wrong={<div className="flex flex-col"><Box w={200} /><div style={{ height: 8 }} /><Box w={200} tone="bg-edge" /><div style={{ height: 24 }} /><Box w={200} /></div>}
      />
      <Pair
        name="Nested corners"
        why="Outer radius is the inner radius plus the padding between: 14 round 4 round 10."
        right={<div style={{ padding: 4, borderRadius: 14 }} className="bg-raised"><Box w={160} r={10} tone="bg-surface" /></div>}
        wrong={<div style={{ padding: 4, borderRadius: 14 }} className="bg-raised"><Box w={160} r={14} tone="bg-surface" /></div>}
      />
      <Pair
        name="Targets"
        why="44 by 44 to press under a finger, and 8 between two that are not one group."
        right={<div className="flex" style={{ gap: 8 }}><Box w={44} h={44} r={10} /><Box w={44} h={44} r={10} /></div>}
        wrong={<div className="flex" style={{ gap: 2 }}><Box w={24} h={24} r={6} /><Box w={24} h={24} r={6} /></div>}
      />
    </div>
  );
}
