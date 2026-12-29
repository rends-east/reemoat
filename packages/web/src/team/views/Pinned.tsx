import { ArrowDown, ArrowUp, FolderClosed, ListChecks, PinOff } from "lucide-react";
import type { ReactNode } from "react";
import { PanelItem, PanelRow, PanelSection, useReorder } from "@reemoat/ui";
import { RowActions } from "../../ui/kit/RowActions";
import { useApp } from "../context";
import { href, type Route } from "../route";
import { movedIn } from "./arrange";
import { useViews } from "./box";

/** The person's own pins of tasks and projects, in their own order; a view stands in the panel already and is not drawn here. */
export function Pinned({ route }: { route: Route }): ReactNode {
  const { store, state } = useApp();
  const views = useViews(store.views);
  const tasks = new Map(state.tasks.map((task) => [task.id, task.title]));
  const rows = [...views.pins]
    .sort((a, b) => a.position - b.position)
    .flatMap((pin) => {
      if (pin.type === "view") return [];
      const name = pin.type === "task" ? tasks.get(pin.id) : state.projects.find((one) => one.id === pin.id)?.name;
      const to = pin.type === "task" ? href.task(pin.id) : href.projectTasks(pin.id);
      return name === undefined ? [] : [{ pin, key: `${pin.type}:${pin.id}`, name, to, icon: pin.type === "task" ? ListChecks : FolderClosed }];
    });
  // Those not listed here keep their places after the rest.
  const put = (next: typeof rows): void => void store.views.orderPins([...next.map((one) => one.pin), ...views.pins.filter((pin) => !rows.some((one) => one.pin === pin))]);
  const reorder = useReorder({
    ids: rows.map((one) => one.key),
    enabled: true,
    onMove: (next) => put(next.map((key) => rows.find((one) => one.key === key)!)),
  });
  if (rows.length === 0) return null;
  return (
    <PanelSection title="Pinned">
      {rows.map((row, index) => (
        <PanelItem key={row.key} drag={reorder.item(row.key)}>
          <PanelRow
            icon={row.icon}
            label={row.name}
            to={row.to}
            active={window.location.hash === row.to && route.section === "work"}
            drag={reorder.press(row.key)}
            actions={
              <RowActions
                label={`Actions for ${row.name}`}
                items={() => [
                  { kind: "act", label: "Move up", icon: ArrowUp, disabled: index === 0, onPick: () => put(movedIn(rows, index, index - 1)) },
                  { kind: "act", label: "Move down", icon: ArrowDown, disabled: index === rows.length - 1, onPick: () => put(movedIn(rows, index, index + 1)) },
                  { kind: "line" },
                  { kind: "act", label: "Unpin", icon: PinOff, onPick: () => void store.views.togglePin(row.pin) },
                ]}
              />
            }
          />
        </PanelItem>
      ))}
    </PanelSection>
  );
}
