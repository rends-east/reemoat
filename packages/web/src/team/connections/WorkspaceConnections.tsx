import { type ReactNode } from "react";
import { Pending, useLoad } from "../account/bits";
import { useApp } from "../context";
import { Panel } from "../settings/kit";
import { ConnectionList } from "./Lists";

export function WorkspaceConnections({ w }: { w: string }): ReactNode {
  const { store } = useApp();
  const list = useLoad(() => store.client.connections.list(w), `connections:${w}`);
  if (list.data === null) return <Panel><Pending of={list} /></Panel>;
  return <ConnectionList w={w} rows={list.data.connections} onEnded={list.reload} />;
}
