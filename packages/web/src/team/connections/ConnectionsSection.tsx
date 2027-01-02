import { CopyButton, Stack, Text, Tabs } from "@reemoat/ui";
import { useState, type ReactNode } from "react";
import { Pending, useLoad } from "../account/bits";
import { useApp } from "../context";
import { Panel } from "../settings/kit";
import { ConnectionList } from "./Lists";
import { snippets, type Snippets } from "./model";

export function ConnectionsSection(): ReactNode {
  const { store } = useApp();
  const list = useLoad(() => store.client.connections.list(null), "connections:");
  if (list.data === null) return <Panel><Pending of={list} /></Panel>;
  return (
    <>
      {list.data.connections.length > 0 && <ConnectionList w={null} rows={list.data.connections} onEnded={list.reload} />}
      <Panel title="Connect a program">
        <HowTo address={list.data.address} />
      </Panel>
    </>
  );
}

const PROGRAMS: { value: keyof Snippets; label: string }[] = [{ value: "command", label: "Claude" }, { value: "codex", label: "Codex" }, { value: "cursor", label: "Cursor" }, { value: "json", label: "JSON" }];

function HowTo({ address }: { address: string | null }): ReactNode {
  const [program, setProgram] = useState<keyof Snippets>("command");
  if (address === null) return <Text tone="muted" as="p">This server has no public address set for programs outside, so none can be connected.</Text>;
  return (
    <Stack gap="xs">
      <Copied what="the address" text={address} />
      <Stack gap="s">
        <Tabs label="Set-up for" items={PROGRAMS} value={program} onChange={setProgram} />
        <Copied what={`the set-up for ${PROGRAMS.find((one) => one.value === program)!.label}`} text={snippets(address)[program]} />
      </Stack>
    </Stack>
  );
}

export function Copied({ what, text }: { what: string; text: string }): ReactNode {
  return (
    <div data-ground="" className="flex min-w-0 items-start gap-1 rounded-lg bg-(--well,var(--color-plate)) p-2">
      <pre className="min-w-0 flex-1 self-center font-mono text-xs whitespace-pre-wrap wrap-anywhere">{text}</pre>
      <CopyButton value={text} label={what} />
    </div>
  );
}
