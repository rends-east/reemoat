import type { ReactNode } from "react";
import "./leastLetters.js";

export function Words({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className="flex flex-wrap items-center justify-center text-center text-2xs gap-x-4 gap-y-2 pointer-coarse:gap-x-6 pointer-coarse:gap-y-6 [&>*]:[zoom:min(1,calc(10*var(--letters-scale,1)/var(--least-letters,1)))] pointer-coarse:[&>*]:[zoom:min(1,calc(12*var(--letters-scale,1)/var(--least-letters,1)))]">
      {children}
    </div>
  );
}
