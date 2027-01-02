import type { ReactNode } from "react";

export type FaceSize = 16 | 20 | 24 | 28 | 32 | 48;

const BOX: Record<FaceSize, string> = { 16: "size-4 text-2xs", 20: "size-5 text-2xs", 24: "size-6 text-2xs", 28: "size-7 text-2xs", 32: "size-8 text-xs", 48: "size-12 text-lg" };
const AGENT_RADIUS: Record<FaceSize, string> = { 16: "rounded-sm", 20: "rounded-sm", 24: "rounded-sm", 28: "rounded-md", 32: "rounded-md", 48: "rounded-md" };

export function Face({ name, kind = "person", size = 24, glyph, image = null, emoji = "" }: { name: string | null; kind?: "person" | "agent" | "workspace"; size?: FaceSize; glyph?: ReactNode; image?: string | null; emoji?: string }): ReactNode {
  const letter = name === null ? "" : ([...name.trim()][0]?.toUpperCase() ?? "");
  return (
    <span aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center overflow-hidden ${kind === "workspace" ? "bg-brand text-on-brand" : kind === "agent" ? "bg-agent text-fg" : "bg-raised text-fg"} font-semibold ${kind === "workspace" && size === 24 ? "size-6 text-xs" : BOX[size]} ${kind === "person" ? "rounded-full" : AGENT_RADIUS[size]}`}>
      {image !== null ? <img src={image} alt="" className="h-full w-full object-cover" /> : emoji !== "" ? <span style={{ fontSize: Math.round(size * 0.58), lineHeight: 1 }}>{emoji}</span> : (glyph ?? letter)}
    </span>
  );
}
