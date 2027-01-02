import type { ReactNode } from "react";
import { Float } from "./Float.js";

export function Foot({ children, ground = "page" }: { children: ReactNode; ground?: "page" | "surface" | "ink" }): ReactNode {
  return (
    <Float ground={ground}>
      <div className="[&>*]:h-9! [&>*]:w-full [&>*]:max-w-none [&>*]:text-sm! [@media(pointer:coarse)]:[&>*]:h-10!">{children}</div>
    </Float>
  );
}
