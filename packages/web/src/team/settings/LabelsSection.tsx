import { Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, Dropdown, FIELD, IconButton, TwoStep } from "../../ui/bits";
import { useApp } from "../context";
import { LabelDot } from "../parts";
import { LABEL_COLORS, type Label, type LabelColor } from "../types";

const colors = LABEL_COLORS.map((value) => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1), adornment: <LabelDot color={value} /> }));

function ColorPick({ value, label, onChange }: { value: LabelColor; label: string; onChange: (next: LabelColor) => void }): ReactNode {
  return <Dropdown variant="chip" label={label} items={colors} value={value} onChange={onChange} trigger={<LabelDot color={value} />} />;
}

function Row({ label, writes }: { label: Label; writes: boolean }): ReactNode {
  const { store } = useApp();
  const [draft, setDraft] = useState<string | null>(null);
  const [armed, setArmed] = useState(false);
  const patch = (change: { name?: string; color?: LabelColor }): void => void store.act((w) => store.client.patchLabel(w, label.id, change));
  const commit = (): void => {
    const name = draft?.trim();
    setDraft(null);
    if (name !== undefined && name !== "" && name !== label.name) patch({ name });
  };
  return (
    <li className="flex min-h-10 items-center gap-2">
      {writes ? <ColorPick value={label.color} label={`Colour of ${label.name}`} onChange={(color) => patch({ color })} /> : <LabelDot color={label.color} />}
      <input
        value={draft ?? label.name}
        readOnly={!writes}
        maxLength={60}
        aria-label={`Name of ${label.name}`}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
        className={`${FIELD} min-w-0 flex-1`}
      />
      {writes && (
        <TwoStep
          armed={armed}
          onArm={setArmed}
          question="Delete this label from every task?"
          act={{ label: "Delete", danger: true, icon: Trash2 }}
          onAct={() => void store.act((w) => store.client.deleteLabel(w, label.id))}
          rest={<IconButton icon={Trash2} label={`Delete ${label.name}`} size="sm" onClick={() => setArmed(true)} />}
        />
      )}
    </li>
  );
}

export function LabelList({ writes }: { writes: boolean }): ReactNode {
  const { store, state } = useApp();
  const [name, setName] = useState("");
  const [color, setColor] = useState<LabelColor>("gray");
  const create = async (): Promise<void> => {
    if (name.trim() !== "" && (await store.createLabel(name.trim(), color)) !== null) setName("");
  };
  return (
    <>
      <ul className="mb-2 flex flex-col gap-1">
        {state.labels.map((label) => (
          <Row key={label.id} label={label} writes={writes} />
        ))}
      </ul>
      {state.labels.length === 0 && <p className="mb-2 text-sm text-muted">No labels yet.</p>}
      {writes && (
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <ColorPick value={color} label="Colour of the new label" onChange={setColor} />
          <input value={name} maxLength={60} aria-label="New label" placeholder="New label" onChange={(event) => setName(event.target.value)} className={`${FIELD} min-w-0 flex-1`} />
          <Button size="sm" type="submit" disabled={name.trim() === ""}>
            Add
          </Button>
        </form>
      )}
    </>
  );
}
