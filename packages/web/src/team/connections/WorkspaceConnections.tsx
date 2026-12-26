import { type ReactNode } from "react";
import { Pending, useLoad } from "../account/bits";
import { useApp } from "../context";
import { CallLog, ConnectionList } from "./Lists";

/** For an owner and an admin, in the workspace's settings. */
export function WorkspaceConnections({ w }: { w: string }): ReactNode {
  const { store } = useApp();
  const list = useLoad(() => store.client.connections.list(w));
  if (list.data === null) return <Pending of={list} />;
  return (
    <>
      <p className="mb-2 text-sm text-muted">Programs that members let act as themselves here.</p>
      <ConnectionList w={w} rows={list.data.connections} onEnded={list.reload} />
      <CallLog w={w} />
    </>
  );
}
