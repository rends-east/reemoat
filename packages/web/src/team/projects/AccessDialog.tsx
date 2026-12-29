import { FormGroup, FormRow, Inline, Stack, Text } from "@reemoat/ui";
import { X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, IconButton } from "../../ui/bits";
import { QuietPick } from "../../ui/kit/QuietPick";
import { AgentAvatar } from "../agents/Avatar";
import { useApp } from "../context";
import { Modal, PersonAvatar } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import type { Access } from "../types";

export const ACCESS_CHOICE: Record<Access, string> = { workspace: "Everyone", private: "Private" };

export interface AccessNext {
  access: Access;
  add: string[];
  drop: string[];
}

/**
 * Who sees a project and who is in its list, in one window; nothing acts before Save.
 * `people` is the list as it stands, `keep` those a closing puts in it (whoever closes it and a person who leads it).
 */
export function AccessDialog({ access, initial = access, people, keep, mayAccess, mayList: listed, save = "Save", onInvite, onSave, onClose }: {
  access: Access;
  /** What is chosen on opening, where that is not what stands. */
  initial?: Access;
  people: readonly string[];
  keep: readonly string[];
  mayAccess: boolean;
  mayList: boolean | ((chosen: Access) => boolean);
  save?: string;
  /** What else leaving for the invitation shuts. */
  onInvite?: () => void;
  /** Answers null when it was kept, else what went wrong. */
  onSave: (next: AccessNext) => Promise<string | null> | string | null;
  onClose: () => void;
}): ReactNode {
  const { state } = useApp();
  const [chosen, setChosen] = useState(initial);
  const mayList = typeof listed === "function" ? listed(chosen) : listed;
  const [added, setAdded] = useState<readonly string[]>([]);
  const [dropped, setDropped] = useState<readonly string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const closing = chosen === "private" && access === "workspace";
  // Nobody is added by opening a project.
  const opening = chosen === "workspace" && access === "private";
  const forced = closing ? keep.filter((id) => !people.includes(id)) : [];
  const guest = (id: string): boolean => state.members.some((one) => one.userId === id && one.role === "guest");
  // While everyone sees it only guests need the list; the others listed are kept, unshown, for Private.
  const open = chosen === "workspace";
  const shown = [...new Set([...people.filter((id) => !dropped.includes(id)), ...forced, ...(opening ? [] : added.filter((id) => !open || guest(id)))])];
  const listedNow = open ? shown.filter(guest) : shown;
  const outside = state.members.filter((member) => !shown.includes(member.userId) && (!open || member.role === "guest"));
  const list = !open || listedNow.length > 0 || state.members.some((member) => member.role === "guest");
  const may = mayAccess || mayList;
  const me = state.me?.id;
  const invites = rightsOf(state.workspace?.role).people;
  const invite = (): void => {
    onClose();
    onInvite?.();
    go(href.setting("members"));
  };
  const joiners = open ? [] : outside.filter((member) => member.role === "owner");
  const agents = open ? [] : state.agents.filter((agent) => !agent.archived && agent.owner !== undefined && shown.includes(agent.owner.id));
  const named = (id: string): string => {
    const member = state.members.find((one) => one.userId === id);
    return member?.name || member?.email || "Somebody";
  };
  const person = (id: string): ReactNode => {
    const email = state.members.find((one) => one.userId === id)?.email;
    const name = named(id);
    return (
      <Inline gap="xs">
        <PersonAvatar id={id} name={name} size={24} />
        <span className="min-w-0">
          <span className="block truncate" title={name}>{name}</span>
          {email != null && email !== name && <Text role="small" tone="muted" as="p">{email}</Text>}
        </span>
      </Inline>
    );
  };
  const roleOf = (id: string): string => {
    if (id === me) return "You";
    const role = state.members.find((one) => one.userId === id)?.role;
    return role === "owner" ? "Owner" : role === "admin" ? "Admin" : role === "guest" ? "Guest" : "";
  };
  const submit = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    const said = await onSave({ access: chosen, add: shown.filter((id) => !people.includes(id)), drop: people.filter((id) => !shown.includes(id)) });
    setBusy(false);
    if (said === null) onClose();
    else setError(said);
  };
  return (
    <Modal
      title="Access"
      onClose={onClose}
      {...(may && {
        footer: (
          <>
            <Button size="sm" onClick={onClose}>Cancel</Button>
            <Button size="sm" tone="finish" disabled={busy} onClick={() => void submit()}>{save}</Button>
          </>
        ),
      })}
    >
      <Stack gap="s" align="stretch">
        {mayAccess && (
          <FormGroup>
            {(["workspace", "private"] as const).map((one) => (
              <FormRow key={one} kind="choose" chosen={chosen === one} label={ACCESS_CHOICE[one]} marker={false} onPress={() => setChosen(one)} />
            ))}
          </FormGroup>
        )}
        {list && (
          <FormGroup title={open ? "Guests" : "People"}>
            {listedNow.length === 0 && !(mayList && !opening && outside.length > 0) && <FormRow label={<Text tone="muted">{open ? "No guest is listed." : "Nobody is listed."}</Text>} />}
            {listedNow.map((id) => (
              <FormRow key={id} marker={false} label={person(id)} {...(!open && roleOf(id) !== "" && { value: roleOf(id) })}>
                {mayList && !forced.includes(id) && (
                  <IconButton
                    icon={X}
                    label={`Remove ${named(id)}`}
                    size="sm"
                    onClick={() => {
                      setDropped([...dropped, id]);
                      setAdded(added.filter((one) => one !== id));
                    }}
                  />
                )}
              </FormRow>
            ))}
            {mayList && !opening && outside.length > 0 && (
              <FormRow label={open ? "Add a guest" : "Add a person"}>
                <QuietPick
                  label={open ? "Add a guest" : "Add a person"}
                  align="right"
                  search
                  value={null}
                  items={outside.map((one) => ({ value: one.userId, label: one.name || (one.email ?? "Somebody") }))}
                  onChange={(id) => {
                    setAdded([...added, id]);
                    setDropped(dropped.filter((one) => one !== id));
                  }}
                  trigger={<span>Choose</span>}
                />
              </FormRow>
            )}
            {mayList && !open && outside.length === 0 && (invites ? <FormRow kind="act" label="Invite somebody…" marker={false} onPress={invite} /> : <FormRow label={<Text tone="muted">Add a person</Text>} value="Nobody left" />)}
            {joiners.map((one) => (
              <FormRow key={one.userId} marker={false} label={<Text tone="muted">{person(one.userId)}</Text>} value="Owner · may join" />
            ))}
          </FormGroup>
        )}
        {agents.length > 0 && (
          <FormGroup title="Agents">
            {agents.slice(0, 6).map((agent) => (
              <FormRow key={agent.id} marker={false} label={<Inline gap="xs"><AgentAvatar agent={agent} size={24} /><span className="min-w-0 truncate" title={agent.name}>{agent.name}</span></Inline>} value={`${named(agent.owner!.id)}'s`} />
            ))}
            {agents.length > 6 && <FormRow marker={false} label={<Text tone="muted">{agents.length - 6} more</Text>} />}
          </FormGroup>
        )}
        {error !== null && <Text role="small" tone="danger" as="p">{error}</Text>}
      </Stack>
    </Modal>
  );
}
