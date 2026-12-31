import { Verbatim } from "@reemoat/ui";
import type { ReactNode } from "react";
import { Markdown } from "../../ui/Markdown";
import { formatted } from "../docs/format";

export function SaidWords({ text }: { text: string }): ReactNode {
  return formatted(text) ? <Markdown text={text} finished breaks /> : <Verbatim>{text}</Verbatim>;
}
