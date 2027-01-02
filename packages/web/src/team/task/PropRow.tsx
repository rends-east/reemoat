import { createContext, useContext, type ReactNode } from "react";
import { Prop } from "@reemoat/ui";

export const CardProps = createContext(false);

export const DenseProps = createContext(false);

export function PropRow({ name, children, title, locked }: { name: string; children: ReactNode; title?: string; locked?: string }): ReactNode {
  const card = useContext(CardProps);
  const dense = useContext(DenseProps);
  return <Prop name={name} card={card} dense={dense} {...(title !== undefined && { title })} {...(locked !== undefined && { locked })}>{children}</Prop>;
}
