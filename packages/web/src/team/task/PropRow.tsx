import { createContext, useContext, type ReactNode } from "react";
import { Prop } from "@reemoat/ui";

/** On a phone the properties are the rows of a card. */
export const CardProps = createContext(false);

/** 32 a row, in a side panel. */
export const DenseProps = createContext(false);

export function PropRow({ name, children, title }: { name: string; children: ReactNode; title?: string }): ReactNode {
  const card = useContext(CardProps);
  const dense = useContext(DenseProps);
  return <Prop name={name} card={card} dense={dense} {...(title !== undefined && { title })}>{children}</Prop>;
}
