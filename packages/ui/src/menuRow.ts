export function menuRow(align: "start" | "center", large = false): string {
  const cross = align === "center" ? "items-center" : "items-start";
  return `tap flex ${large ? "min-h-7 text-base leading-6" : "min-h-6 text-sm leading-5"} w-full ${cross} gap-2 rounded-sm px-2 py-0.5 text-left [@media(pointer:coarse)]:min-h-11`;
}
