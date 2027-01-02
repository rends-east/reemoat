import { useState, type ReactNode } from "react";
import { Empty, Button, Inline, SearchInput } from "@reemoat/ui";
import { Plus } from "lucide-react";
import type { Me } from "../../wire.js";
import { SaveMark, SettingsBody, useSaveMark } from "../settings/kit.js";
import { Pending, useAccountApi, useLoad } from "./bits.js";
import { People } from "./People.js";
import { Settings } from "./Settings.js";

function Admin({ title, actions, children }: { title: string; actions?: ReactNode; children: (me: Me) => ReactNode }): ReactNode {
  const api = useAccountApi();
  const me = useLoad(() => api.me(), "me");
  return (
    <SettingsBody title={title} {...(actions !== undefined && me.data?.isAdmin === true && { actions })}>
      {me.data === null ? <Pending of={me} /> : !me.data.isAdmin ? <Empty page>Only this server's admin sees these</Empty> : children(me.data)}
    </SettingsBody>
  );
}

export function PeoplePage(): ReactNode {
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  return (
    <Admin
      title="People"
      actions={
        <Inline gap="s">
          <div className="w-48">
            <SearchInput label="Find a person" value={query} onChange={setQuery} placeholder="Name or email" size="sm" />
          </div>
          <Button size="sm" kind="primary" icon={Plus} onClick={() => setAdding(true)}>Add person</Button>
        </Inline>
      }
    >
      {(me) => <People me={me} query={query} adding={adding} onAdding={setAdding} />}
    </Admin>
  );
}

export function ServerSettingsPage(): ReactNode {
  const [mark, report] = useSaveMark();
  return <Admin title="Server settings" actions={<SaveMark {...mark} />}>{() => <Settings report={report} />}</Admin>;
}
