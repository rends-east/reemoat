import { useSyncExternalStore, type ReactNode } from "react";
import { SwitchRow } from "../bits";
import { groupsVersion, setTaskBoard, subscribeGroups, taskBoardOn } from "../groups";
import { Group } from "../kit/List";

/** Whether the list leads with the board or with All. This device's own choice, as its tab and the order of its machines are (Q3.749). */
export function TaskBoardSetting(): ReactNode {
  useSyncExternalStore(subscribeGroups, groupsVersion);
  const on = taskBoardOn();
  return (
    <Group title="This device">
      <SwitchRow title="Task board" subline="Every machine's tasks, in place of All." on={on} onToggle={() => setTaskBoard(!on)} />
    </Group>
  );
}
