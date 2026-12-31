export function menuRow(align: "start" | "center"): string {
  const cross = align === "center" ? "items-center" : "items-start";
  return `tap flex min-h-9 w-full ${cross} gap-2 rounded-md px-2 py-2 text-left text-sm [@media(pointer:coarse)]:min-h-11`;
}
