import { useEffect, useState } from "react";
import { useApp } from "../context";
import { machineDaemon } from "./daemon";
import { readyRuntimes } from "./model";

/** Whether one of my online machines has a runtime ready; null while that is not known. */
export function useReady(machineId: string, online: boolean): boolean | null {
  const { store } = useApp();
  const [ready, setReady] = useState<boolean | null>(null);
  useEffect(() => {
    setReady(null);
    if (!online) return;
    let gone = false;
    machineDaemon(machineId, store.client.sessions)
      .client.agents()
      .then((answer) => {
        if (!gone) setReady(readyRuntimes(answer.agents).length > 0);
      })
      .catch(() => {
        // Unknown: the server's list is read instead.
      });
    return () => {
      gone = true;
    };
  }, [store, machineId, online]);
  return ready;
}
