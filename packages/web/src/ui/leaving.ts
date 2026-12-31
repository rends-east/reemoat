import { useEffect, useRef, useState, type AnimationEvent } from "react";

export function useLeaving(
  open: boolean,
  backstopMs: number,
): {
  shown: boolean;
  leaving: boolean;
  onAnimationEnd: (event: AnimationEvent<HTMLElement>) => void;
} {
  const [leaving, setLeaving] = useState(false);
  const wasOpen = useRef(false);
  if (open !== wasOpen.current) {
    wasOpen.current = open;
    setLeaving(!open);
  }
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setLeaving(false), backstopMs);
    return () => window.clearTimeout(timer);
  }, [leaving, backstopMs]);

  const onAnimationEnd = (event: AnimationEvent<HTMLElement>): void => {
    if (!leaving || event.target !== event.currentTarget) return;
    setLeaving(false);
  };

  return { shown: open || leaving, leaving, onAnimationEnd };
}
