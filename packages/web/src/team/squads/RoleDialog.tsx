import { useState, type ReactNode } from "react";
import { Button as KitButton, Dialog, DialogBody, DialogFoot, DialogHead, Form as KitForm, FormGroup, FormRow, TextArea } from "@reemoat/ui";
import { useApp } from "../context";
import type { SquadMember } from "./types";

export function RoleDialog({ member, onClose, onSave }: { member: SquadMember; onClose: () => void; onSave: (role: string) => void }): ReactNode {
  const { state } = useApp();
  const name = member.type === "agent" ? (state.agents.find((one) => one.id === member.id)?.name ?? "An archived agent") : state.members.find((one) => one.userId === member.id)?.name || "Somebody";
  const [role, setRole] = useState(member.role === "leader" ? "" : member.role);
  return (
    <Dialog title={`Role of ${name}`} width="sm" onClose={onClose}>
      <DialogHead />
      <KitForm onSubmit={() => onSave(role.trim())}>
        <DialogBody>
          <FormGroup note="In a few words.">
            <FormRow label="Role" field={<TextArea bare verbatim autoFocus rows={1} label="Role" maxLength={200} placeholder="Role" value={role} onChange={(next) => setRole(next.replace(/\s+/g, " "))} />} />
          </FormGroup>
        </DialogBody>
        <DialogFoot>
          <KitButton kind="quiet" onClick={onClose}>Cancel</KitButton>
          <KitButton kind="finish" type="submit">Save</KitButton>
        </DialogFoot>
      </KitForm>
    </Dialog>
  );
}
