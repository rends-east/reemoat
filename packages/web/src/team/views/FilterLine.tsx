import type { FilterCondition, FilterField, PropField, ViewFilter } from "@reemoat/protocol";
import { ConditionChip, ConditionLine, Pill, Text, type ConditionKeep } from "@reemoat/ui";
import { Plus } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { useApp } from "../context";
import { useOrderedProjects } from "../projects/FolderTree";
import type { FilterAt } from "./FilterMenu";
import { chipWords, fieldName, isGroup, withRule, type Named } from "./filter";

export type LineAt = FilterAt & { only?: FilterField | PropField; start?: boolean };

export function FilterLine({ filter, may, at, addRef, onOpen, change, keep }: { filter: ViewFilter; may: boolean; at: LineAt | null; addRef: Ref<HTMLButtonElement>; onOpen: (next: LineAt | null) => void; change: (next: ViewFilter) => void; keep: ConditionKeep }): ReactNode {
  const { state } = useApp();
  const projects = useOrderedProjects();
  const named: Named = { members: state.members, agents: state.agents, squads: state.squads, projects, labels: state.labels, statuses: state.statuses, properties: state.properties };
  const open = at?.only;
  const seen = new Map<string, number>();
  const key = (field: string): string => {
    const nth = seen.get(field) ?? 0;
    seen.set(field, nth + 1);
    return `${field}:${nth}`;
  };
  const press = (more: Omit<LineAt, "anchor">) => (button: HTMLElement): void => onOpen({ anchor: { current: button }, ...more });
  const remove = (index: number, name: string): { remove: { label: string; onPress: () => void } } => ({ remove: { label: `Remove ${name}`, onPress: () => change(withRule(filter, index, null)) } });
  const chips = filter.rules.flatMap((rule, index): ReactNode[] => {
    if (isGroup(rule)) {
      const words = `Advanced, ${rule.rules.length} ${rule.rules.length === 1 ? "condition" : "conditions"}`;
      return [<ConditionChip key={key("group")} words={words} {...(may && { onPress: press({ start: true }), ...remove(index, "the advanced conditions") })} />];
    }
    if (rule.values.length === 0 && rule.field !== open) return [];
    const name = fieldName(rule.field, named);
    const words = rule.values.length === 0 ? name : chipWords(rule as FilterCondition, named);
    return [<ConditionChip key={key(rule.field)} words={words} expanded={open === rule.field} {...(may && { onPress: press({ only: rule.field }), ...remove(index, name) })} />];
  });
  if (open !== undefined && !filter.rules.some((rule) => !isGroup(rule) && rule.field === open)) {
    chips.push(<ConditionChip key={`${open}:0`} words={fieldName(open, named)} expanded {...(may && { onPress: press({ only: open }) })} />);
  }
  if (at?.start === true && !filter.rules.some(isGroup)) {
    chips.push(<ConditionChip key="group:0" words="Advanced" expanded {...(may && { onPress: press({ start: true }) })} />);
  }
  return (
    <ConditionLine keep={keep}>
      {may && (
        <Pill ref={addRef} fill icon={Plus} haspopup="menu" expanded={at !== null && at.only === undefined} onClick={(event) => press({})(event.currentTarget)}>Add filter</Pill>
      )}
      {chips}
      {chips.length === 0 && <Text role="small" tone="muted">No conditions yet, so this view shows every task.</Text>}
    </ConditionLine>
  );
}
