import { useEffect, useRef, useState, type ReactNode } from "react";
import { Monitor, Plus } from "lucide-react";
import { Button as KitButton, FormGroup, FormRow, IconButton, Inline, ListRow, SearchInput, Stack, Text, Bin } from "@reemoat/ui";
import { AgentGlyph } from "../../../ui/AgentIcons";
import { isBuiltinAgentId } from "../../../wire";
import { MachineDialog } from "../../people/Machines";
import { go, href } from "../../route";
import type { Machine } from "../../types";
import type { Fields } from "../model";
import { machineState, ownedBy, shownMachines, type WhereProblems } from "./steps";

export function RuntimeMark({ id, name, size = 16 }: { id: string; name: string; size?: number }): ReactNode {
  if (isBuiltinAgentId(id)) return <AgentGlyph agent={id} size={size} />;
  return (
    <span aria-hidden="true" title={name}>
      <Text role="caption" weight={600}>{name[0]?.toUpperCase() ?? "?"}</Text>
    </span>
  );
}

const LANDS_MS = 250;

export interface Unfinished {
  key: string;
  name: string;
  where: string;
  href: string;
  onOpen: () => void;
  onRemove: () => void;
}

export function StepWhere({
  fields,
  usable,
  problems,
  drafts,
  onRuntime,
  onAdded,
}: {
  fields: Fields;
  usable: readonly Machine[];
  problems: WhereProblems;
  drafts: readonly Unfinished[];
  onRuntime: (machine: Machine, harness: string) => void;
  onAdded: (machineId: string) => void;
}): ReactNode {
  const [adding, setAdding] = useState(false);
  const [landing, setLanding] = useState(false);
  const had = useRef<ReadonlySet<string>>(new Set());
  const add = (): void => {
    had.current = new Set(usable.map((one) => one.id));
    setAdding(true);
  };
  useEffect(() => {
    if (!landing) return;
    const timer = window.setTimeout(() => {
      const come = usable.find((one) => !had.current.has(one.id));
      const own = come === undefined ? null : document.querySelector(`[data-machine="${CSS.escape(come.id)}"]`);
      (own?.querySelector<HTMLElement>("[role=radio]") ?? own?.querySelector<HTMLElement>("button") ?? document.querySelector<HTMLElement>("[data-add-machine] button"))?.focus();
      setLanding(false);
    }, LANDS_MS);
    return () => window.clearTimeout(timer);
  }, [landing]);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Readonly<Record<string, boolean>>>({});
  const opened = fields.machineId;
  const searched = query.trim() !== "";
  const many = usable.length + usable.reduce((sum, one) => sum + one.harnesses.length, 0) > 5;
  const shown = shownMachines(usable, query);
  const own = usable.filter((one) => one.mine);
  const lent = usable.filter((one) => !one.mine);
  const adds = <FormRow kind="act" lead={<Plus size={16} aria-hidden="true" />} label="Add a machine…" onPress={add} />;
  const row = (machine: Machine): ReactNode => {
    const expanded = searched || (open[machine.id] ?? machine.id === opened);
    const owner = ownedBy(machine);
    return (
      <div key={machine.id} data-machine={machine.id}>
        <FormRow
          kind="disclosure"
          open={expanded}
          lead={<Monitor size={16} aria-hidden="true" />}
          label={
            owner === null ? (
              machine.name
            ) : (
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="min-w-0 truncate">{machine.name}</span>
                <Text role="small" tone="muted">{owner}</Text>
              </span>
            )
          }
          marker={machine.name}
          value={machineState(machine)}
          mark={
            <Inline gap="2xs">
              {machine.harnesses.map((one) => (
                <RuntimeMark key={one.id} id={one.id} name={one.name} />
              ))}
            </Inline>
          }
          onPress={() => setOpen({ ...open, [machine.id]: !expanded })}
        />
        {expanded && (
          <div role="radiogroup" aria-label={`Runtimes of ${machine.name}`}>
            {machine.harnesses.map((one) => (
              <FormRow
                key={one.id}
                kind="choose"
                nested
                chosen={fields.machineId === machine.id && fields.harness === one.id}
                label={
                  <Inline gap="xs">
                    <RuntimeMark id={one.id} name={one.name} />
                    <Text>{one.name}</Text>
                  </Inline>
                }
                onPress={() => onRuntime(machine, one.id)}
              />
            ))}
            {machine.harnesses.length === 0 &&
              (machine.mine ? <FormRow kind="act" nested label="Set up a runtime" onPress={() => go(href.machine(machine.id))} /> : <FormRow label={<Text tone="muted">No runtime on it yet</Text>} />)}
          </div>
        )}
      </div>
    );
  };
  return (
    <Stack gap="s">
      {drafts.length > 0 && (
        <FormGroup title="Unfinished drafts">
          {drafts.map((one) => (
            <ListRow key={one.key} title={one.name} note={one.where} href={one.href} onOpen={one.onOpen}>
              <IconButton icon={Bin} label={`Delete the draft ${one.name}`} onClick={one.onRemove} />
            </ListRow>
          ))}
        </FormGroup>
      )}
      {many && <SearchInput label="Search machines and runtimes" placeholder="Search" value={query} onChange={setQuery} />}
      {(own.length > 0 || lent.length === 0) && (
        <FormGroup {...((drafts.length > 0 || usable.length === 0 || lent.length > 0) && { title: "Machines" })}>
          {shown.filter((one) => one.mine).map(row)}
          {shown.length === 0 && usable.length > 0 && <FormRow label={<Text tone="muted">No match</Text>} />}
          {usable.length === 0 ? (
            <div data-add-machine="" className="py-2">
              <KitButton wide kind="primary" icon={Plus} onClick={add}>Add a machine…</KitButton>
            </div>
          ) : (
            adds
          )}
        </FormGroup>
      )}
      {lent.length > 0 && (
        <FormGroup title="Shared with you">
          {shown.filter((one) => !one.mine).map(row)}
          {!shown.some((one) => !one.mine) && <FormRow label={<Text tone="muted">No match</Text>} />}
        </FormGroup>
      )}
      {own.length === 0 && lent.length > 0 && <FormGroup>{adds}</FormGroup>}
      {problems.runtime !== undefined && <Text role="small" tone="danger" as="p">{problems.runtime}</Text>}
      {adding && <MachineDialog onClose={() => (setAdding(false), setLanding(true))} onAgent={onAdded} />}
    </Stack>
  );
}
