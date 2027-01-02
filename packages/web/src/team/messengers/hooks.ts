import { useSettled } from "@reemoat/ui";
import { useKept } from "../kept";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../../http";
import { useApp } from "../context";
import { refusalWords } from "./model";
import type { AccountLink, Messengers } from "./types";

export interface MessengersRead {
  data: (Messengers & { links: AccountLink[] }) | null;
  failed: string | null;
  reload(): void;
}

export function useMessengers(): MessengersRead {
  const { store, state } = useApp();
  const w = state.workspace?.id;
  const [held, setHeld] = useState<{ w: string; data: MessengersRead["data"]; failed: string | null } | null>(null);
  const [kept, keep] = useKept<NonNullable<MessengersRead["data"]>>(`messengers ${w}`);
  const [turn, setTurn] = useState(0);
  const reload = useCallback(() => setTurn((now) => now + 1), []);
  useEffect(() => {
    if (w === undefined) return;
    let live = true;
    Promise.all([store.client.messengers.list(w), store.client.messengers.links(w)]).then(
      ([list, links]) => {
        if (!live) return;
        keep({ ...list, links });
        setHeld({ w, data: { ...list, links }, failed: null });
      },
      (cause) => {
        if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
        else if (live) setHeld((now) => ({ w, data: now?.w === w ? now.data : null, failed: refusalWords(cause) }));
      },
    );
    return () => {
      live = false;
    };
  }, [store, w, state.messengerTick, turn]);
  const own = held !== null && held.w === w ? held : null;
  const data = own?.data ?? kept;
  const failed = own?.failed ?? null;
  const settled = useSettled(data !== null || failed !== null);
  return { data: settled ? data : null, failed: settled ? failed : null, reload };
}
