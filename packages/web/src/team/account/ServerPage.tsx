import { useState, type ReactNode } from "react";
import { Button } from "@reemoat/ui";
import { Empty } from "../../ui/bits";
import type { Me } from "../../wire.js";
import { SettingsBody } from "../settings/kit.js";
import { Pending, useAccountApi, useLoad } from "./bits.js";
import { People } from "./People.js";
import { Settings } from "./Settings.js";

/** Hiding it is not the guard: identity refuses every one of these calls to anybody but an admin. */
function Admin({ title, wide = false, actions, children }: { title: string; wide?: boolean; actions?: ReactNode; children: (me: Me) => ReactNode }): ReactNode {
  const api = useAccountApi();
  const me = useLoad(() => api.me());
  return (
    <SettingsBody title={title} wide={wide} {...(actions !== undefined && me.data?.isAdmin === true && { actions })}>
      {me.data === null ? <Pending of={me} /> : !me.data.isAdmin ? <Empty>Only this server's admin sees these.</Empty> : children(me.data)}
    </SettingsBody>
  );
}

export function PeoplePage(): ReactNode {
  const [adding, setAdding] = useState(false);
  return (
    <Admin title="People" wide actions={<Button size="sm" kind="primary" onClick={() => setAdding(true)}>Add person</Button>}>
      {(me) => <People me={me} adding={adding} onAdding={setAdding} />}
    </Admin>
  );
}

export function ServerSettingsPage(): ReactNode {
  return <Admin title="Server settings">{() => <Settings />}</Admin>;
}
