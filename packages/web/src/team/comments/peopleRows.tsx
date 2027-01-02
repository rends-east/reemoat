import type { MenuItem } from "@reemoat/ui";
import { PersonAvatar } from "../parts";
import type { Member } from "../types";

export const memberName = (members: readonly Member[], id: string): string => {
  const found = members.find((one) => one.userId === id);
  return found?.name || found?.email || "Somebody";
};

export function peopleRows(members: readonly Member[], ids: readonly string[], picked: readonly string[], toggle: (id: string) => void): MenuItem[] {
  return ids.map((id) => {
    const name = memberName(members, id);
    return { kind: "pick", label: name, mark: <PersonAvatar id={id} name={name} size={20} />, checked: picked.includes(id), keep: true, onPick: () => toggle(id) };
  });
}
