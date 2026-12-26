import { type ReactNode } from "react";
import { Empty } from "../../ui/bits";
import type { Me } from "../../wire.js";
import { SettingsBody } from "../settings/kit.js";
import { Pending, useAccountApi, useLoad } from "./bits.js";
import { People } from "./People.js";
import { Settings } from "./Settings.js";

/** Hiding it is not the guard: identity refuses every one of these calls to anybody but an admin. */
function Admin({ title, children }: { title: string; children: (me: Me) => ReactNode }): ReactNode {
  const api = useAccountApi();
  const me = useLoad(() => api.me());
  return (
    <SettingsBody title={title}>
      {me.data === null ? <Pending of={me} /> : !me.data.isAdmin ? <Empty>Only this server's admin sees these.</Empty> : children(me.data)}
    </SettingsBody>
  );
}

export function PeoplePage(): ReactNode {
  return <Admin title="People">{(me) => <People me={me} />}</Admin>;
}

export function ServerSettingsPage(): ReactNode {
  return <Admin title="Server settings">{() => <Settings />}</Admin>;
}
