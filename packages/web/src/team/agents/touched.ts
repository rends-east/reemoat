import { useEffect, useState } from "react";
import { useApp } from "../context";

/** The names of the agents that have the thing, read once `asked`; null until they are known. */
export function useTouched(asked: boolean, has: (w: string, agentId: string) => Promise<boolean>): string | null {
  const { state } = useApp();
  const w = state.workspace?.id ?? "";
  const [names, setNames] = useState<string | null>(null);
  useEffect(() => {
    if (!asked) return setNames(null);
    let gone = false;
    const agents = state.agents.filter((one) => !one.archived);
    // One that will not say is left out.
    void Promise.all(agents.map((one) => has(w, one.id).then((yes) => (yes ? one.name : null), () => null))).then((found) => {
      if (!gone) setNames(found.filter((name) => name !== null).join(", "));
    });
    return () => {
      gone = true;
    };
  }, [asked, w]);
  return names;
}

export const touchedWords = (names: string | null): string => (names === null ? "Looking for the agents that have it…" : names === "" ? "No agent you can see has it." : `It goes from: ${names}.`);
