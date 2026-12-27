import { useState, type ReactNode } from "react";
import { CONTROL_H, useControlSize, type ControlSize } from "./controlSize.js";
import { useFieldName } from "./Field.js";
import { FIELD_BOX } from "./Input.js";
import { Stepper } from "./Stepper.js";

/** A whole or decimal number. Typing is free and the value is told only while it is a number in range; the box is put right when it is left. */
export function NumberInput({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  size,
  disabled,
  invalid,
}: {
  label?: string;
  value: number | null;
  onChange: (next: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  size?: ControlSize;
  disabled?: boolean;
  invalid?: boolean;
}): ReactNode {
  const height = useControlSize(size);
  const named = useFieldName(label);
  const [typed, setTyped] = useState<string | null>(null);
  const shown = typed ?? (value === null ? "" : String(value));
  const wrong = typed !== null && typed !== "" && !fits(Number(typed), min, max);
  const stepTo = (by: -1 | 1): void => {
    setTyped(null);
    onChange(clamp((value ?? 0) + by * step, min, max));
  };
  return (
    <div className="inline-flex max-w-full flex-wrap items-center gap-2">
      <input
        {...named}
        aria-invalid={invalid === true || wrong ? true : named["aria-invalid"]}
        type="text"
        inputMode={Number.isInteger(step) ? "numeric" : "decimal"}
        value={shown}
        disabled={disabled}
        onChange={(event) => {
          const text = event.target.value;
          if (!/^-?\d*\.?\d*$/.test(text)) return;
          setTyped(text);
          if (text === "") onChange(null);
          else if (fits(Number(text), min, max)) onChange(Number(text));
        }}
        onBlur={() => setTyped(null)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          stepTo(event.key === "ArrowUp" ? 1 : -1);
        }}
        className={`${FIELD_BOX} ${CONTROL_H[height]} w-14 px-2 text-right tabular-nums`}
      />
      <Stepper label={named["aria-label"] ?? "Count"} canMinus={value === null || min === undefined || value > min} canPlus={value === null || max === undefined || value < max} onStep={stepTo} />
    </div>
  );
}

function fits(n: number, min: number | undefined, max: number | undefined): boolean {
  return Number.isFinite(n) && (min === undefined || n >= min) && (max === undefined || n <= max);
}

export function clamp(n: number, min: number | undefined, max: number | undefined): number {
  return Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
}
