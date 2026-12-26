import { type ReactNode } from "react";
import { Empty } from "../../ui/bits";
import { PageBody } from "../parts.js";
import { PageHeader } from "../shell/PageHeader.js";
import { Pending, useAccountApi, useLoad } from "./bits.js";
import { People } from "./People.js";
import { Settings } from "./Settings.js";

/** Hiding it is not the guard: identity refuses every one of these calls to anybody but an admin. */
export function ServerPage(): ReactNode {
  const api = useAccountApi();
  const me = useLoad(() => api.me());
  return (
    <>
      <PageHeader title="This server" />
      <PageBody>
        {me.data === null ? (
          <Pending of={me} />
        ) : !me.data.isAdmin ? (
          <Empty>Only this server's admin sees these.</Empty>
        ) : (
          <>
            <People me={me.data} />
            <Settings />
          </>
        )}
      </PageBody>
    </>
  );
}
