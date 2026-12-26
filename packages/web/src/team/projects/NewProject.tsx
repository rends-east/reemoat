import { Lock, UserRound, Users } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { Button, Icon, type DropdownItem } from "../../ui/bits";
import { QuietPick } from "../../ui/kit/QuietPick";
import type { ProjectFields } from "../api";
import { assigneeItems } from "../board/Assign";
import { SHORTCUT, DayChip } from "../board/Chips";
import { Sheet } from "../board/Sheet";
import { leadChat } from "../checkins/api";
import { useApp } from "../context";
import { PRIORITY_NAME, PriorityMark } from "../parts";
import { PROJECT_STATUSES, type Access, type Priority, type ProjectStatus } from "../types";
import { LeadName, type Lead } from "./fields";
import { ACCESS_NAME, accessItems } from "./ProjectPage";
import { PROJECT_STATUS_NAME } from "./words";

const BLANK = { description: "", status: "planned", priority: "none", leadType: null, leadId: null, startOn: null, dueOn: null } satisfies ProjectFields;

export function NewProject({ onClose, onGreeted }: { onClose: () => void; onGreeted: (chat: { chatId: string; project: string }) => void }): ReactNode {
  const { store, state } = useApp();
  const [name, setName] = useState("");
  const [access, setAccess] = useState<Access>("workspace");
  const [fields, setFields] = useState<Required<ProjectFields>>(BLANK);
  const [bare, setBare] = useState(false);
  const [busy, setBusy] = useState(false);
  const nameRef = useRef<HTMLInputElement | null>(null);
  const set = (patch: ProjectFields): void => setFields((held) => ({ ...held, ...patch }));

  const create = async (): Promise<void> => {
    if (busy) return;
    if (name.trim() === "") {
      setBare(true);
      nameRef.current?.focus();
      return;
    }
    setBusy(true);
    const openLead = fields.leadType === "agent";
    let greeted: { chatId: string; project: string } | null = null;
    const made = await store.act(async (w) => {
      const project = await store.client.createProject(w, name.trim(), access, { ...fields, ...(openLead && { openLead }) });
      const chatId = openLead ? await leadChat(store.client.checkins, w, project.id) : null;
      if (chatId !== null) greeted = { chatId, project: project.name };
    });
    setBusy(false);
    if (!made) return;
    await store.refreshPeople();
    if (greeted !== null) onGreeted(greeted);
    onClose();
  };

  const [none, ...rest] = assigneeItems(state.agents, state.members, false, false);
  const leadItems: DropdownItem<string>[] = [{ ...none!, label: "No lead" }, ...rest.map((one) => ({ ...one, description: null }))];
  const leadValue = fields.leadId === null ? "" : fields.leadType === "person" ? `person:${fields.leadId}` : fields.leadId;
  const pickLead = (next: string): void => {
    const lead: Lead = next === "" ? { leadType: null, leadId: null } : next.startsWith("person:") ? { leadType: "person", leadId: next.slice("person:".length) } : { leadType: "agent", leadId: next };
    set(lead);
  };

  return (
    <Sheet
      title="New project"
      onClose={onClose}
      name={{ value: name, onChange: setName, label: "Project name", placeholder: "Project name", maxLength: 120 }}
      nameRef={nameRef}
      invalid={bare}
      text={{ value: fields.description, onChange: (description) => set({ description }), label: "Description", placeholder: "Add a description…" }}
      chips={
        <>
          <QuietPick<Access>
            look="chip"
            label="Who sees it"
            value={access}
            items={accessItems}
            onChange={setAccess}
            trigger={
              <>
                <Icon as={access === "private" ? Lock : Users} size={14} className="shrink-0 text-faint" />
                <span className="truncate">{ACCESS_NAME[access]}</span>
              </>
            }
          />
          <QuietPick<ProjectStatus>
            look="chip"
            label="State"
            value={fields.status}
            items={PROJECT_STATUSES.map((value) => ({ value, label: PROJECT_STATUS_NAME[value] }))}
            onChange={(status) => set({ status })}
            trigger={<span className="truncate">{PROJECT_STATUS_NAME[fields.status]}</span>}
          />
          <QuietPick<Priority>
            look="chip"
            label="Priority"
            value={fields.priority}
            items={(Object.keys(PRIORITY_NAME) as Priority[]).map((value) => ({ value, label: PRIORITY_NAME[value], adornment: <PriorityMark priority={value} /> }))}
            onChange={(priority) => set({ priority })}
            trigger={
              <>
                <PriorityMark priority={fields.priority} />
                <span className="truncate">{fields.priority === "none" ? "Priority" : PRIORITY_NAME[fields.priority]}</span>
              </>
            }
          />
          <QuietPick<string>
            look="chip"
            label="Lead"
            value={leadValue}
            items={leadItems}
            search
            onChange={pickLead}
            trigger={
              fields.leadId === null ? (
                <>
                  <Icon as={UserRound} size={14} className="shrink-0 text-faint" />
                  <span>Lead</span>
                </>
              ) : (
                <LeadName leadType={fields.leadType} leadId={fields.leadId} />
              )
            }
          />
          <DayChip name="Start" value={fields.startOn ?? ""} onChange={(next) => set({ startOn: next === "" ? null : next })} />
          <DayChip name="Due" value={fields.dueOn ?? ""} onChange={(next) => set({ dueOn: next === "" ? null : next })} />
        </>
      }
      foot={
        <>
          <span className="mr-auto" />
          <Button size="sm" tone="primary" type="submit" disabled={busy}>
            Create project
            <span aria-hidden className="text-2xs opacity-70 [@media(pointer:coarse)]:hidden">{SHORTCUT}</span>
          </Button>
        </>
      }
      onSubmit={() => void create()}
    />
  );
}
