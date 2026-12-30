import { Verbatim } from "@reemoat/ui";
import type { ReactNode } from "react";
import { Markdown } from "../../ui/Markdown";
import { formatted } from "../docs/format";

/** A person's words in a bubble: drawn as Markdown where they carry any, else as typed. */
export function SaidWords({ text }: { text: string }): ReactNode {
  return formatted(text) ? <Markdown text={text} finished breaks /> : <Verbatim>{text}</Verbatim>;
}
