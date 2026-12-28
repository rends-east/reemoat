import type { ReactNode, Ref, TextareaHTMLAttributes } from "react";
import { FIELD_BARE, FIELD_BOX } from "./Input.js";

/** What takes the rest of an `Inline`, and may shrink below its text. */
export function Grow({ children }: { children?: ReactNode }): ReactNode {
  return <div className="min-w-0 flex-1">{children}</div>;
}

export type GrowLook = "plain" | "title" | "mono" | "field" | "bare";

// `box` sizes both the field and its twin; `bar` is its sides where a bar may come, `still` where none does.
const LOOKS: Record<GrowLook, { box: string; still: string; bar: string; field: string; twin: string; padY: string; line: number }> = {
  plain: { box: "py-1 text-sm leading-5", still: "px-2", bar: "px-bar-2", field: "bg-transparent", twin: "", padY: "0.5rem", line: 20 },
  title: { box: "py-1 text-xl font-semibold", still: "px-2", bar: "px-bar-2", field: "rounded-md border border-transparent bg-transparent hover:border-edge focus:border-edge-strong", twin: "border", padY: "calc(0.5rem + 2px)", line: 28 },
  mono: { box: "py-1 font-mono text-sm leading-[22px]", still: "px-2", bar: "px-bar-2", field: "rounded-md border border-transparent bg-transparent focus:border-edge-strong", twin: "border", padY: "calc(0.5rem + 2px)", line: 22 },
  field: { box: "py-2", still: "px-3", bar: "px-bar-3", field: FIELD_BOX, twin: "border text-sm leading-5", padY: "calc(1rem + 2px)", line: 20 },
  bare: { box: "", still: "", bar: "", field: FIELD_BARE, twin: "text-sm leading-5", padY: "0px", line: 20 },
};

const CAP = { window: "40dvh", half: "50dvh" } as const;

export type GrowAreaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "className" | "style" | "value" | "rows"> & {
  value: string;
  look?: GrowLook;
  /** The most lines it shows before a bar comes; a title has none. */
  most?: number | keyof typeof CAP | "none";
  /** The fewest lines, or half the window. */
  least?: number | "half";
  ref?: Ref<HTMLTextAreaElement> | undefined;
};

/** A field as tall as its words: they stand unseen in a twin that gives the height, so no script measures and nothing above it moves. */
export function GrowArea({ value, look = "plain", most = 8, least = 1, placeholder, ref, ...rest }: GrowAreaProps): ReactNode {
  const shape = LOOKS[look];
  const cap = look === "title" ? "none" : most;
  const bar = cap !== "none";
  const sides = bar ? shape.bar : shape.still;
  const scroll = bar ? "overflow-y-auto" : "overflow-hidden";
  const lines = (count: number): string => `calc(${count} * ${shape.line}px + ${shape.padY})`;
  // The title's size is set here, since the touch rule for 16px fields would shrink it.
  const type = look === "title" ? { fontSize: "var(--text-xl)", lineHeight: "var(--text-xl--line-height)" } : undefined;
  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)]">
      <div
        aria-hidden="true"
        data-field-twin=""
        style={{ ...type, minHeight: least === "half" ? "50dvh" : lines(least), maxHeight: cap === "none" ? undefined : typeof cap === "number" ? lines(cap) : CAP[cap] }}
        className={`invisible [grid-area:1/1] min-w-0 whitespace-pre-wrap wrap-anywhere [contain:inline-size] ${shape.box} ${shape.twin} ${sides} ${scroll}`}
      >
        {`${value === "" ? (placeholder ?? "") : value}​`}
      </div>
      <textarea
        {...rest}
        ref={ref}
        rows={1}
        value={value}
        placeholder={placeholder}
        style={type}
        className={`no-focus-ring [grid-area:1/1] block h-full min-h-0 w-full min-w-0 resize-none outline-none wrap-anywhere ${shape.field} ${shape.box} ${sides} ${scroll}`}
      />
    </div>
  );
}
