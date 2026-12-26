import { type ReactNode } from "react";
import { CopyButton } from "../../ui/kit/CopyButton";
import { Pending, useLoad } from "../account/bits";
import { useApp } from "../context";
import { Section } from "../people/TeamPage";
import { CallLog, ConnectionList } from "./Lists";
import { snippets } from "./model";

/** On one's own account page. */
export function ConnectionsSection(): ReactNode {
  const { store } = useApp();
  const list = useLoad(() => store.client.connections.list(null));
  return (
    <Section title="Programs connected to your account">
      {list.data === null ? (
        <Pending of={list} />
      ) : (
        <>
          <ConnectionList w={null} rows={list.data.connections} onEnded={list.reload} />
          <CallLog w={null} />
          <HowTo address={list.data.address} />
        </>
      )}
    </Section>
  );
}

function HowTo({ address }: { address: string | null }): ReactNode {
  if (address === null) return <p className="mt-3 text-sm text-muted">This server has no public address set for programs outside, so none can be connected.</p>;
  const { command, json } = snippets(address);
  return (
    <div className="mt-3">
      <p className="mb-1 text-sm">To connect one, give it this address. Your browser then opens and asks you.</p>
      <Copied what="the address" text={address} />
      <p className="mt-2 mb-1 text-xs text-muted">In a terminal</p>
      <Copied what="the command" text={command} />
      <p className="mt-2 mb-1 text-xs text-muted">For a program set up by a file</p>
      <Copied what="the JSON" text={json} />
    </div>
  );
}

function Copied({ what, text }: { what: string; text: string }): ReactNode {
  return (
    <div className="flex min-w-0 items-start gap-1 rounded-lg border border-edge p-2">
      <pre className="min-w-0 flex-1 self-center font-mono text-xs whitespace-pre-wrap wrap-anywhere">{text}</pre>
      <CopyButton value={text} label={what} />
    </div>
  );
}
