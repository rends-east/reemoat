/** A row of a menu or a list in a layer. Alignment is an argument because an appended alignment utility loses to the base one by stylesheet order. */
export function menuRow(align: "start" | "center"): string {
  const cross = align === "center" ? "items-center" : "items-start";
  return `tap flex min-h-9 w-full ${cross} gap-2 rounded-md px-2 py-2 text-left text-sm [@media(pointer:coarse)]:min-h-11`;
}
