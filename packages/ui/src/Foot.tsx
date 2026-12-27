import type { ReactNode } from "react";
import { Float } from "./Float.js";

/** The foot of a form: after the last card, one step of the column below it, the main act across the whole column (a `Button wide`) and nothing else; `Cancel` stands at the right end of the title's line. In a long form it floats at the pane's bottom (see `Float`). */
export function Foot({ children, ground = "page" }: { children: ReactNode; ground?: "page" | "surface" | "ink" }): ReactNode {
  return (
    <Float ground={ground}>
      <div className="[&>*]:h-11! [&>*]:w-full [&>*]:max-w-none [&>*]:text-base!">{children}</div>
    </Float>
  );
}
