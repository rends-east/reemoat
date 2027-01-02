import { useEffect } from "react";
import { useKept } from "../kept";
import { useApp } from "../context";
import { machineDaemon } from "./daemon";
import { readyRuntimes } from "./model";

export function useReady(machineId: string, online: boolean): boolean | null {
  const { store } = useApp();
  const [ready, setReady] = useKept<boolean>(`ready ${machineId}`);
  useEffect(() => {
    if (!online) return;
    let gone = false;
    machineDaemon(machineId, store.client.sessions)
      .client.agents()
      .then((answer) => {
        if (!gone) setReady(readyRuntimes(answer.agents).length > 0);
      })
      .catch(() => {
      });
    return () => {
      gone = true;
    };
  }, [store, machineId, online]);
  return online ? ready : null;
}
