import { Confirm } from "@reemoat/ui";
import { useState, type ReactNode } from "react";
import type { AppsApi } from "./api";
import { connect, type Away } from "./connect";
import type { AccountScope } from "./types";

/** Signing in to an app, with the one window that says where it leads when that is another site. */
export function useSignIn(api: AppsApi, workspace: string): { signIn: (serverId: string, scope: AccountScope, requestId?: string) => Promise<void>; asks: ReactNode } {
  const [away, setAway] = useState<Away | null>(null);
  const signIn = async (serverId: string, scope: AccountScope, requestId?: string): Promise<void> => {
    setAway(await connect(api, workspace, serverId, scope, requestId));
  };
  const asks = away !== null && (
    <Confirm
      title={`Continue at ${away.host}?`}
      confirm="Continue"
      onClose={() => setAway(null)}
      onConfirm={() => {
        setAway(null);
        away.go();
      }}
    />
  );
  return { signIn, asks };
}
