import { createContext, useContext, type ReactNode } from "react";
import { Prop } from "@reemoat/ui";

/** On a phone the properties are the rows of a card. */
export const CardProps = createContext(false);

export function PropRow({ name, children, title }: { name: string; children: ReactNode; title?: string }): ReactNode {
  const card = useContext(CardProps);
  return <Prop name={name} card={card} {...(title !== undefined && { title })}>{children}</Prop>;
}
