import { createElement, lazy, useState, type ComponentType, type ReactNode } from "react";

export function chunk<P extends object>(load: () => Promise<ComponentType<P>>): { (props: P): ReactNode; loaded(): boolean; preload(): Promise<void> } {
  let ready: ComponentType<P> | null = null;
  const fetch = async (): Promise<{ default: ComponentType<P> }> => {
    ready = await load();
    return { default: ready };
  };
  const later = lazy(fetch) as unknown as ComponentType<P>;
  const Chunk = (props: P): ReactNode => {
    const [shown] = useState(() => ready ?? later);
    return createElement(shown, props);
  };
  Chunk.loaded = (): boolean => ready !== null;
  Chunk.preload = async (): Promise<void> => {
    if (ready === null) await fetch();
  };
  return Chunk;
}
