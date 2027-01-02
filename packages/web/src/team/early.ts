import { askApps, appsKey } from "./apps/hooks";
import { AppsPage } from "./apps/lazy";
import { keeper } from "./kept";
import { SETTINGS_PAGES } from "./settings/lazy";
import { askBoard, askMonths } from "./people/Machines";
import type { TeamStore } from "./store";
import { askAnalytics } from "./usage/hooks";

export async function loadPages(): Promise<void> {
  for (const page of SETTINGS_PAGES) await page.preload().catch(() => {});
}

export async function askEarly(store: TeamStore, w: string): Promise<void> {
  const keep = keeper();
  const asks = [
    () => AppsPage.preload(),
    async () => keep(appsKey(w), await askApps(store.client.apps, w)),
    () => askBoard(store, w),
    () => askMonths(store, w),
    () => askAnalytics(store, w),
  ];
  for (const ask of asks) {
    try {
      await ask();
    } catch {}
  }
}
