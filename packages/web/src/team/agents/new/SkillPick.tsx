import { useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { CheckRow, FormGroup, FormRow, IconButton, ListRow, Popover, SearchInput, Stack, Text } from "@reemoat/ui";
import { useApp } from "../../context";

export function SkillPick({ chosen, onChange }: { chosen: readonly string[]; onChange: (skills: string[]) => void }): ReactNode {
  const { state } = useApp();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const anchor = useRef<HTMLDivElement | null>(null);
  const all = state.skills;
  const needle = query.trim().toLowerCase();
  const panel = useRef<HTMLDivElement | null>(null);
  const emptied = (): void => {
    if (query === "") return;
    setQuery("");
    panel.current?.querySelector("input")?.focus();
  };
  const shown = (all ?? []).filter((one) => needle === "" || one.name.toLowerCase().includes(needle));
  return (
    <FormGroup title="Skills">
      {chosen.map((id) => {
        const name = all?.find((one) => one.id === id)?.name ?? "A skill you do not see";
        return (
          <ListRow key={id} title={name} marker="Skills">
            <IconButton icon={X} label={`Remove ${name}`} onClick={() => onChange(chosen.filter((one) => one !== id))} />
          </ListRow>
        );
      })}
      {all !== null && all.length === 0 ? (
        <FormRow marker="Skills" label={<Text tone="muted">No skills here yet</Text>} />
      ) : (
        <div ref={anchor} data-setting="Skills">
          <FormRow
            kind="act"
            label={all === null ? "Loading skills…" : "Add skills"}
            onPress={() => {
              setQuery("");
              setOpen(!open);
            }}
          />
        </div>
      )}
      {open && (
        <Popover anchor={anchor} label="Skills" width="20rem" onClose={() => setOpen(false)} initialFocus={(panel) => panel.querySelector<HTMLElement>("input")}>
          <div ref={panel}>
          <Stack gap="xs">
            <SearchInput label="Search skills" placeholder="Search" value={query} onChange={setQuery} />
            <div>
              {shown.map((one) => (
                <CheckRow key={one.id} plain label={one.name} checked={chosen.includes(one.id)} onChange={(on) => (onChange(on ? [...chosen, one.id] : chosen.filter((each) => each !== one.id)), emptied())} />
              ))}
              {shown.length === 0 && <Text tone="muted" as="p">No match</Text>}
            </div>
          </Stack>
          </div>
        </Popover>
      )}
    </FormGroup>
  );
}
