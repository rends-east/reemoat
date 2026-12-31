import { useRef, type ReactNode } from "react";

export function useNewTab(): { open: (url: string) => void; link: ReactNode } {
  const ref = useRef<HTMLAnchorElement | null>(null);
  return {
    open: (url) => {
      if (ref.current === null) return;
      ref.current.href = url;
      ref.current.click();
    },
    link: <a ref={ref} target="_blank" rel="noopener noreferrer" hidden aria-hidden="true" tabIndex={-1} />,
  };
}
