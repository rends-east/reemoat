import type { ReactNode } from "react";

export function DangerRow({ children, onPress }: { children: ReactNode; onPress: () => void }): ReactNode {
  return (
    <div className="flex justify-center">
      <button
        type="button"
        onClick={onPress}
        className="tap relative inline-flex items-center rounded-capsule px-3 text-sm leading-5 font-medium text-danger [@media(hover:hover)]:hover:bg-hover [@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:inset-x-0 [@media(pointer:coarse)]:after:-top-2 [@media(pointer:coarse)]:after:-bottom-4 [@media(pointer:coarse)]:after:content-['']"
      >
        {children}
      </button>
    </div>
  );
}
