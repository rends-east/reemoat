import type { ReactNode } from "react";

const ROW = "tap relative isolate flex min-h-11 w-full items-center justify-end py-3 text-right text-sm leading-5 font-semibold before:absolute before:-inset-x-2 before:inset-y-0 before:-z-10 before:rounded-md [@media(hover:hover)]:hover:before:bg-hover data-lit:before:bg-chosen data-lit:before:ring-2 data-lit:before:ring-brand data-lit:before:ring-inset";
const RULED = "[[data-fcard]>&]:after:absolute [[data-fcard]>&]:after:inset-x-0 [[data-fcard]>&]:after:bottom-0 [[data-fcard]>&]:after:h-px [[data-fcard]>&]:after:bg-edge";

export function DangerRow({ children, plain = false, onPress }: { children: string; plain?: boolean; onPress: () => void }): ReactNode {
  return (
    <button type="button" data-setting={children} data-dense="" onClick={onPress} className={`${ROW} ${RULED} ${plain ? "text-fg" : "text-danger"}`}>
      {children}
    </button>
  );
}
