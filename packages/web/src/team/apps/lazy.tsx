import { Skeleton, useSettled } from "@reemoat/ui";
import { Plus } from "lucide-react";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { IconButton } from "../../ui/bits";
import { chunk } from "../chunk";
import { useApp } from "../context";
import { keeper, keptRead } from "../kept";
import { PageBody } from "../parts";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { appsKey, askApps, isStaff } from "./hooks";

export const AppsPage = chunk(() => import("./AppsPage").then((module) => module.AppsPage));

export function AppsPlace(): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [asked, setAsked] = useState(() => AppsPage.loaded() && keptRead(appsKey(w)) !== undefined);
  useEffect(() => {
    if (asked) return;
    let live = true;
    const keep = keeper();
    void Promise.allSettled([AppsPage.preload(), askApps(store.client.apps, w).then((held) => keep(appsKey(w), held))]).then(() => live && setAsked(true));
    return () => {
      live = false;
    };
  }, [store, w]);
  const settled = useSettled(asked);
  const waiting = (
    <>
      <PageHeader title="Apps">{isStaff(state.workspace?.role) && <IconButton icon={Plus} label="New app" size="nav" onClick={() => go(href.app("new"))} />}</PageHeader>
      <PageBody wide>
        <Skeleton rows={2} />
      </PageBody>
    </>
  );
  return settled ? (
    <Suspense fallback={waiting}>
      <AppsPage />
    </Suspense>
  ) : (
    waiting
  );
}
