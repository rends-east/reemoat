import { useEffect, useState } from "react";
import { ApiError } from "../../http";
import { useApp } from "../context";

/** Read again on every word of a squad; a failed second read keeps what is shown, and `take` shows what a write answered. */
export function useRead<T>(read: (w: string) => Promise<T>, deps: readonly unknown[]): { value: T | undefined; failed: ApiError | true | null; again(): void; take(next: T): void } {
  const { store, state } = useApp();
  const [value, setValue] = useState<T>();
  const [failed, setFailed] = useState<ApiError | true | null>(null);
  const [tries, setTries] = useState(0);
  const w = state.workspace?.id ?? "";
  useEffect(() => {
    let live = true;
    read(w).then(
      (next) => {
        if (!live) return;
        setValue(next);
        setFailed(null);
      },
      (cause) => {
        if (ApiError.isApiError(cause) && cause.status === 401) return store.signedOut();
        if (live) setFailed(ApiError.isApiError(cause) ? cause : true);
      },
    );
    return () => {
      live = false;
    };
  }, [w, tries, ...deps]);
  return { value, failed, again: () => setTries(tries + 1), take: setValue };
}
