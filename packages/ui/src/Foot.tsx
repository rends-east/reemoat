import type { ReactNode } from "react";
import { Float } from "./Float.js";

export function Foot({ children, ground = "page" }: { children: ReactNode; ground?: "page" | "surface" | "ink" }): ReactNode {
  return (
    <Float ground={ground}>
      <div className="[&>*]:h-11! [&>*]:w-full [&>*]:max-w-none [&>*]:text-base!">{children}</div>
    </Float>
  );
}
