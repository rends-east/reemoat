import { useEffect, useState, type ReactNode } from "react";
import { Badge, Button, Dot, Notice, ProgressBar, Spinner, Stack, Text, UnreadCount } from "@reemoat/ui";

export const title = "Colours";

const STEPS = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"] as const;
const OWN = new Set(["slate-900", "blue-500"]);

const PAIRS: [string, string, string, number][] = [
  ["on-act", "act", "the words of the main button: white on near-black (dark: black on near-white), 600", 4.5],
  ["on-act", "act-hover", "the same, hovered", 4.5],
  ["on-act", "act-press", "the same, pressed", 4.5],
  ["on-count", "count", "the figure in the left menu's round count: white on slate", 4.5],
  ["on-finish", "finish", "the words of the finishing button: white on deep pink; hover and pressed are the next two steps", 4.5],
  ["on-finish", "finish-hover", "the same, hovered", 4.5],
  ["on-finish", "finish-press", "the same, pressed", 4.5],
  ["on-mark-fill", "mark-fill", "the figure of a count in a list: white on deep pink", 4.5],
  ["fg", "agent", "the ground of an agent's face or emoji; a person stays grey", 4.5],
  ["mark-edge", "surface", "the 1px edge that lifts a pink dot off white (a mark, never alone)", 2],
  ["on-brand", "brand", "white on blue: a tick, a switch, the chosen day, Done", 4.5],
  ["brand", "surface", "a fill or a mark of what is on or chosen: a tick, a switch, a tab's line", 3],
  ["focus", "raised", "the focus ring, on the hardest ground it meets", 3],
  ["live-ink", "surface", "a running agent's thin marks: the spinner's arc, the ring of the dot", 4.5],
  ["link", "surface", "a link in text, underlined", 4.5],
  ["fg", "brand-soft", "a selected card, a place to drop, selected text", 4.5],
  ["fg", "live-soft", "the ground of '1 agent working'", 4.5],
  ["wait", "wait-soft", "the In review badge, the only plum", 4.5],
  ["danger", "surface", "it failed, this destroys", 4.5],
  ["danger", "raised", "the same on a raised ground", 4.5],
  ["edge-strong", "surface", "the edge of a control", 3],
];

const STATES: [string, string][] = [
  ["hover", "under the pointer, no ground of its own"],
  ["chosen", "chosen, open or pressed, no ground of its own"],
  ["fill", "a ground at rest: a chip, a field"],
  ["fill-hover", "that ground under the pointer"],
  ["fill-press", "that ground open or pressed"],
];

function rgbOf(value: string): [number, number, number] {
  const probe = document.createElement("span");
  probe.style.color = value;
  document.body.append(probe);
  const [r = 0, g = 0, b = 0] = (/rgba?\(([^)]+)\)/.exec(getComputedStyle(probe).color)?.[1] ?? "0,0,0").split(/[ ,/]+/).map(Number);
  probe.remove();
  return [r, g, b];
}
const hexOf = (value: string): string => `#${rgbOf(value).map((one) => one.toString(16).padStart(2, "0")).join("")}`;
const channel = (v: number): number => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const lum = ([r, g, b]: [number, number, number]): number => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const ratio = (one: string, other: string): number => {
  const a = lum(rgbOf(one));
  const b = lum(rgbOf(other));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
};

function useTheme(): string {
  const [theme, setTheme] = useState(document.documentElement.dataset["theme"] ?? "light");
  useEffect(() => {
    const watch = new MutationObserver(() => setTheme(document.documentElement.dataset["theme"] ?? "light"));
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => watch.disconnect();
  }, []);
  return theme;
}

function Ramp({ name }: { name: "lime" | "slate" | "blue" | "plum" }): ReactNode {
  const have = STEPS.filter((step) => getComputedStyle(document.documentElement).getPropertyValue(`--${name}-${step}`).trim() !== "");
  return (
    <div className="flex flex-wrap gap-2">
      {have.map((step) => (
        <div key={step} className="flex w-20 flex-col gap-1">
          <div style={{ background: `var(--${name}-${step})` }} className="h-10 rounded-tile" />
          <Text role="caption" weight={OWN.has(`${name}-${step}`) ? 600 : 400}>{name} {step}</Text>
          {OWN.has(`${name}-${step}`) && <Text role="caption" tone="faint">{hexOf(`var(--${name}-${step})`)}</Text>}
        </div>
      ))}
    </div>
  );
}

function PairRow({ ink, ground, use, min, theme }: { ink: string; ground: string; use: string; min: number; theme: string }): ReactNode {
  const got = theme === "" ? 0 : ratio(`var(--color-${ink})`, `var(--color-${ground})`);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div style={{ background: `var(--color-${ground})`, color: `var(--color-${ink})` }} className="flex h-10 w-fit min-w-40 shrink-0 items-center justify-center rounded-tile px-4 text-sm font-medium whitespace-nowrap">{ink} on {ground}</div>
      <Text role="small" tone={got >= min ? "fg" : "danger"} mono>{got.toFixed(2)}:1 (owes {min})</Text>
      <div className="min-w-0 max-[600px]:basis-full"><Text role="small" tone="muted">{use}</Text></div>
    </div>
  );
}

function Pair({ name, right, why }: { name: string; right: ReactNode; why: string }): ReactNode {
  return (
    <Stack gap="xs">
      <Text role="heading">{name}</Text>
      <Text role="small" tone="muted">{why}</Text>
      <div className="w-fit rounded-sheet bg-surface p-4">{right}</div>
    </Stack>
  );
}

export default function Colours(): ReactNode {
  const theme = useTheme();
  return (
    <Stack gap="xl">
      <Stack gap="xs"><Text role="heading">Slate and blue, the owner's own steps in bold (plum only for In review; lime stays in the charts)</Text><Ramp name="slate" /><Ramp name="blue" /><Ramp name="plum" /></Stack>
      <Stack gap="xs">
        <Text role="heading">The grounds</Text>
        <div className="flex max-w-xl flex-col gap-3 rounded-sheet bg-ink p-4">
          <Text role="small">ink: the rail, the status line, a page that holds one card</Text>
          <div className="flex overflow-hidden rounded-lg border border-edge">
            <div className="w-40 shrink-0 border-r border-edge bg-panel p-4">
              <Text role="small">panel: the side panel</Text>
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-3 bg-page p-4">
              <Text role="small">page: the page, its header, rows of a list</Text>
              <div className="rounded-sheet bg-plate p-4"><Text role="small">plate: a comment, a figure, code, a notice</Text></div>
              <div className="rounded-md bg-sunken p-3">
                <div className="rounded-md bg-surface p-3"><Text role="small">surface on sunken: a card on a board's column; layers too</Text></div>
              </div>
              <div className="rounded-md bg-raised p-3"><Text role="small">raised: an opaque step over a sticky cell</Text></div>
            </div>
          </div>
        </div>
      </Stack>
      <Stack gap="xs">
        <Text role="heading">The five grounds of a state, in the {theme} palette</Text>
        <div className="flex flex-wrap gap-2 rounded-sheet bg-surface p-4">
          {STATES.map(([name, use]) => (
            <div key={name} className="flex w-40 flex-col gap-1">
              <div style={{ background: `var(--color-${name})` }} className="flex h-10 items-center justify-center rounded-sm"><Text role="small">{name}</Text></div>
              <Text role="caption" tone="muted">{use}</Text>
            </div>
          ))}
        </div>
      </Stack>
      <Stack gap="xs">
        <Text role="heading">Roles on their grounds, in the {theme} palette, contrast live</Text>
        {PAIRS.map(([ink, ground, use, min]) => <PairRow key={`${ink}-${ground}`} ink={ink} ground={ground} use={use} min={min} theme={theme} />)}
      </Stack>
      <Stack gap="xs">
        <Text role="heading">All the colours at work</Text>
        <div className="flex max-w-md flex-col gap-3 rounded-sheet bg-surface p-4">
          <div className="flex items-center gap-2"><Text>Builder is working</Text><Spinner /></div>
          <ProgressBar label="Moving" value={null} />
          <ProgressBar label="Done so far" value={0.6} />
          <div className="flex items-center gap-2"><Text weight={500}>Reviewer waits for you</Text><UnreadCount>3</UnreadCount><Badge tone="wait">In review</Badge></div>
          <Notice tone="wait">Rate-limit the sign-in route asks to be accepted.</Notice>
          <div className="flex items-center gap-2"><Text tone="danger">The run failed</Text><Dot tone="danger" /></div>
          <div><Button kind="primary">Accept</Button></div>
        </div>
      </Stack>
      <Pair name="Pink waits, the dark button presses" why="An unread mark is a small pink dot at the end of its line; the one main button is near-black with white words." right={<div className="flex items-center gap-3"><Text>Needs you</Text><Dot tone="mark" /><Button kind="primary">Answer</Button></div>} />
      <Pair name="Blue is on and chosen" why="A tick, a switch that is on, a chosen day and a link are blue; a working agent keeps its own mark." right={<div className="flex items-center gap-3"><Text>Builder is working</Text><Spinner /></div>} />
    </Stack>
  );
}
