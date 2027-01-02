import { useEffect, useState } from "react";
import { useApp } from "../context";

export interface Extra {
  key: string;
  name: string;
  asks: boolean;
  give(w: string, agentId: string): Promise<unknown>;
}

const unapproved = (state: string): boolean => state === "pending" || state === "changed";

export function useExtras(source: string | undefined): Extra[] {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [found, setFound] = useState<Extra[]>([]);
  useEffect(() => {
    if (source === undefined) return;
    let gone = false;
    const { skills, tools, apps } = store.client;
    const none = (): never[] => [];
    void Promise.all([
      skills.links(w, source).catch(none),
      tools.links(w, source).catch(none),
      tools.list(w, source).catch(none),
      apps.links(w, source).catch(none),
    ]).then(([had, servers, own, linked]) => {
      if (gone) return;
      const theirs = new Set(own.filter((one) => one.agentId === source).map((one) => one.id));
      const appIds = new Set(linked.map((one) => one.serverId));
      setFound([
        ...had
          .filter((one) => one.enabled && one.restricted !== true)
          .map((one): Extra => ({ key: `skill:${one.skillId}`, name: one.name, asks: unapproved(one.state), give: (to, id) => skills.give(to, id, [one.skillId]) })),
        ...servers
          .filter((one) => one.enabled && !theirs.has(one.serverId) && !appIds.has(one.serverId))
          .map((one): Extra => ({ key: `server:${one.serverId}`, name: one.name, asks: unapproved(one.state), give: (to, id) => tools.put(to, id, one.serverId) })),
        ...linked
          .filter((one) => one.enabled)
          .map((one): Extra => ({ key: `app:${one.serverId}`, name: one.name, asks: unapproved(one.state), give: (to, id) => apps.put(to, id, one.serverId, { scope: one.scope, level: one.level }) })),
      ]);
    });
    return () => {
      gone = true;
    };
  }, [store, w, source]);
  return found;
}
