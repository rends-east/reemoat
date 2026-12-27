import type { ReactNode } from "react";

export type FaceSize = 16 | 20 | 24 | 32 | 48;

const BOX: Record<FaceSize, string> = { 16: "size-4 text-[0.5625rem]", 20: "size-5 text-[0.625rem]", 24: "size-6 text-2xs", 32: "size-8 text-xs", 48: "size-12 text-lg" };
const AGENT_RADIUS: Record<FaceSize, string> = { 16: "rounded-sm", 20: "rounded-sm", 24: "rounded-sm", 32: "rounded-md", 48: "rounded-md" };

/** Who: a person is a circle, an agent a rounded square, so the two are told apart without colour. It carries the first letter, or a glyph the holder gives. */
export function Face({ name, kind = "person", size = 24, glyph }: { name: string | null; kind?: "person" | "agent"; size?: FaceSize; glyph?: string }): ReactNode {
  const letter = name === null ? "" : ([...name.trim()][0]?.toUpperCase() ?? "");
  return (
    <span aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center ${kind === "agent" ? "bg-agent" : "bg-raised"} font-semibold text-fg ${BOX[size]} ${kind === "person" ? "rounded-full" : AGENT_RADIUS[size]}`}>
      {glyph ?? letter}
    </span>
  );
}
