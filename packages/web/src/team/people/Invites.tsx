import { Copy, Link2, X } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button, Dropdown, Icon, IconButton } from "../../ui/bits";
import { useApp } from "../context";
import { Button as KitButton, Checkbox, Dialog, DialogBody, DialogFoot, DialogHead, Form, FormGroup, FormRow, Input, Stack, Text } from "@reemoat/ui";
import { copy, day, ROLE_NAME } from "../parts";
import { href, shareable } from "../route";
import type { Invitation, Link, Role } from "../types";
import { Panel, SettingsCard, SettingsGroup } from "../settings/kit";

/** A dropdown beside fields and buttons takes their height. */
const TALL = "flex [&>button]:min-h-11";

const roleItems = (roles: readonly Role[]) => roles.map((role) => ({ value: role, label: ROLE_NAME[role] }));

const INVITE_REFUSAL: Record<string, string> = {
  already_member: "That person is already a member.",
  already_invited: "That address is already invited.",
  bad_email: "That is not an email address.",
  invitation_rate_limited: "Too many invitations were sent lately. Try again later.",
};

const ROLE_WORDS: Record<Exclude<Role, "owner">, string> = {
  admin: "Manage members and settings",
  member: "Create and work on tasks",
  guest: "Views and comments on the projects shared with them. Can't run agents.",
};

export function InviteDialog({ onClose }: { onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Exclude<Role, "owner">>("member");
  const [chosen, setChosen] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<(Invitation & { mailed?: boolean }) | null>(null);
  const ready = email.trim() !== "" && (role !== "guest" || chosen.length > 0);

  const submit = async (): Promise<void> => {
    if (!ready) return;
    setError(null);
    try {
      setMade(await store.client.invite(w, email.trim(), role, role === "guest" ? chosen : undefined));
      await store.refreshPeople();
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError((ApiError.isApiError(cause) ? INVITE_REFUSAL[cause.code] : undefined) ?? errorText(cause));
    }
  };

  if (made !== null) {
    return (
      <Dialog title="Invite member" onClose={onClose}>
        <DialogHead />
        <DialogBody>
          <div role="status">
            {made.mailed === true ? (
              <p className="text-sm">A letter was sent to {made.email}.</p>
            ) : (
              <>
                <p className="text-sm">No letter was sent. Give {made.email} this link:</p>
                <CopyRow value={shareable(href.invite(made.id))} what="Link" />
              </>
            )}
          </div>
        </DialogBody>
        <DialogFoot>
          <KitButton size="sm" kind="primary" onClick={onClose}>Close</KitButton>
        </DialogFoot>
      </Dialog>
    );
  }
  return (
    <Dialog title="Invite member" onClose={onClose}>
      <DialogHead />
      <Form onSubmit={() => void submit()}>
        <DialogBody>
          <Stack gap="s">
            <FormGroup>
              <FormRow label="Email" field={<Input bare label="Email address" type="email" autoFocus value={email} onChange={setEmail} placeholder="name@example.com" />} />
            </FormGroup>
            <FormGroup title="Role">
              {(["member", "admin", "guest"] as const).map((one) => (
                <FormRow
                  key={one}
                  kind="choose"
                  chosen={role === one}
                  onPress={() => setRole(one)}
                  label={
                    <span className="flex flex-col">
                      <span>{ROLE_NAME[one]}</span>
                      <span className="text-2xs text-muted">{ROLE_WORDS[one]}</span>
                    </span>
                  }
                />
              ))}
            </FormGroup>
            {role === "guest" &&
              (state.projects.length === 0 ? (
                <Text tone="muted">There is no project to give a guest. Make one first.</Text>
              ) : (
                <FormGroup title="Projects this guest sees">
                  {state.projects.map((project) => (
                    <FormRow key={project.id} label={project.name}>
                      <Checkbox hideLabel label={project.name} checked={chosen.includes(project.id)} onChange={(on) => setChosen(on ? [...chosen, project.id] : chosen.filter((one) => one !== project.id))} />
                    </FormRow>
                  ))}
                </FormGroup>
              ))}
            {error !== null && <p role="alert" className="text-xs text-danger">{error}</p>}
          </Stack>
        </DialogBody>
        <DialogFoot>
          <KitButton size="sm" kind="quiet" onClick={onClose}>Cancel</KitButton>
          <KitButton size="sm" kind="finish" type="submit" disabled={!ready}>{role === "guest" ? "Invite guest" : "Invite"}</KitButton>
        </DialogFoot>
      </Form>
    </Dialog>
  );
}

export function useInvitations(may: boolean): { list: Invitation[]; load: () => Promise<void> } {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [list, setList] = useState<Invitation[]>([]);
  const load = useCallback(async (): Promise<void> => {
    if (may) await store.act(async (id) => setList(await store.client.invitations(id)));
  }, [store, may]);
  useEffect(() => void load(), [load, w, state.peopleTick]);
  return { list, load };
}

export function PendingInvitations({ list, onChanged }: { list: readonly Invitation[]; onChanged: () => Promise<void> }): ReactNode {
  const { store } = useApp();
  if (list.length === 0) return <FormGroup><FormRow label={<Text tone="muted">No pending invitations.</Text>} /></FormGroup>;
  return (
    <SettingsGroup>
      <SettingsCard>
        {list.map((one) => (
          <div key={one.id} className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
            <span className="min-w-0 flex-1 basis-40">
              <span className="block truncate text-sm">{one.email}</span>
              <span className="block text-xs text-muted">{ROLE_NAME[one.role]} · Sent {day(one.createdAt)} · Expires {day(one.expiresAt)}</span>
            </span>
            <span className="ml-auto flex items-center gap-1">
              <Button size="sm" tone="ghost" onClick={() => copy(shareable(href.invite(one.id)), "Link")}>
                <Icon as={Copy} size={13} />
                Copy link
              </Button>
              <IconButton icon={X} label={`Withdraw the invitation to ${one.email}`} size="sm" onClick={() => void store.act((id) => store.client.withdrawInvitation(id, one.id)).then(onChanged)} />
            </span>
          </div>
        ))}
      </SettingsCard>
    </SettingsGroup>
  );
}

function CopyRow({ value, what }: { value: string; what: string }): ReactNode {
  return (
    <div className="mt-1 flex items-center gap-2">
      <code className="min-w-0 flex-1 truncate text-xs">{value}</code>
      <Button size="sm" onClick={() => copy(value, what)}>
        <Icon as={Copy} size={13} />
        Copy
      </Button>
    </div>
  );
}

const LIVES = [
  { value: "24", label: "1 day" },
  { value: "168", label: "7 days" },
  { value: "720", label: "30 days" },
  { value: "", label: "Never expires" },
];
const USES = [
  { value: "1", label: "One use" },
  { value: "10", label: "10 uses" },
  { value: "", label: "Any number of uses" },
];

/** One live link to a workspace; a new one ends the old. */
export function ShareLink(): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [link, setLink] = useState<Link | null>(null);
  const [role, setRole] = useState<Role>("member");
  const [hours, setHours] = useState("168");
  const [uses, setUses] = useState("");

  const load = useCallback(async (): Promise<void> => {
    await store.act(async (id) => setLink((await store.client.links(id))[0] ?? null));
  }, [store]);
  useEffect(() => void load(), [load, w, state.peopleTick]);

  const spent = link !== null && ((link.expiresAt !== null && link.expiresAt <= Date.now()) || link.usesLeft === 0);
  const picker = (label: string, items: { value: string; label: string }[], value: string, onChange: (next: string) => void): ReactNode => (
    <Dropdown className={TALL} label={label} items={items} value={value} onChange={onChange} trigger={<span>{items.find((one) => one.value === value)?.label}</span>} />
  );

  return (
    <Panel title="Invite link" note="Anybody with the link joins; a new one ends the old.">
      {link !== null && (
        <div className="mb-3 rounded-lg bg-surface px-3 py-2">
          <p className="text-xs text-muted">
            {spent ? "This link no longer works." : `Anybody with it joins as ${ROLE_NAME[link.role]}.`} {link.expiresAt === null ? "Never expires" : `Expires ${day(link.expiresAt)}`}
            {link.usesLeft === null ? "" : ` · ${link.usesLeft} ${link.usesLeft === 1 ? "use" : "uses"} left`}
          </p>
          {!spent && <CopyRow value={shareable(href.join(link.code))} what="Link" />}
          <Button size="sm" tone="ghost" className="mt-1" onClick={() => void store.act((id) => store.client.revokeShareLink(id)).then(load)}>
            Revoke link
          </Button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Dropdown<Role> className={TALL} label="Role" items={roleItems(["admin", "member"])} value={role} onChange={setRole} trigger={<span>{ROLE_NAME[role]}</span>} />
        {picker("Lifetime", LIVES, hours, setHours)}
        {picker("Uses", USES, uses, setUses)}
        <Button size="sm"
          onClick={() =>
            void store.act(async (id) => setLink(await store.client.createLink(id, { role, ...(hours !== "" && { hours: Number(hours) }), ...(uses !== "" && { uses: Number(uses) }) })))
          }
        >
          <Icon as={Link2} size={14} />
          {link === null ? "Create link" : "Replace link"}
        </Button>
      </div>
    </Panel>
  );
}
