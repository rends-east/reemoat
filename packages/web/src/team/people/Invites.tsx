import { X } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { Button as KitButton, CopyButton, Dialog, DialogBody, DialogFoot, DialogHead, Form, FormGroup, FormRow, IconButton, Input, ListRow, QuietPick, Stack, Text } from "@reemoat/ui";
import { copy, day, ProjectChecks, ROLE_NAME } from "../parts";
import { href, shareable } from "../route";
import type { Invitation, Link, Role } from "../types";
import { ConfirmAct, SettingsCard, SettingsGroup, useServer } from "../settings/kit";
import { useOrderedProjects } from "../projects/FolderTree";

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
  guest: "Sees and comments in the projects named here",
};

export function InviteDialog({ onClose }: { onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const ordered = useOrderedProjects();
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
      const invited: Invitation & { mailed?: boolean } = await store.client.invite(w, email.trim(), role, role === "guest" ? chosen : undefined);
      await store.refreshPeople();
      setMade(invited);
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError((ApiError.isApiError(cause) ? INVITE_REFUSAL[cause.code] : undefined) ?? errorText(cause));
    }
  };

  // A letter that went needs no second press; the dialog closes on a word.
  const sent = made !== null && made.mailed === true;
  useEffect(() => {
    if (!sent || made === null) return;
    toast("ok", `A letter was sent to ${made.email}.`);
    onClose();
  }, [sent]);

  if (made !== null) {
    if (sent) return null;
    return (
      <Dialog title="Invite member" still onClose={onClose}>
        <DialogHead />
        <DialogBody>
          <div role="status">
            <Stack gap="xs">
              <Text as="p">No letter was sent. Give {made.email} this link:</Text>
              <FormGroup>
                <FormRow label={<span className="block truncate font-mono text-xs">{shareable(href.invite(made.id))}</span>}>
                  <CopyButton value={shareable(href.invite(made.id))} label="the link" />
                </FormRow>
              </FormGroup>
            </Stack>
          </div>
        </DialogBody>
        <DialogFoot>
          <KitButton size="sm" kind="primary" onClick={onClose}>Close</KitButton>
        </DialogFoot>
      </Dialog>
    );
  }
  return (
    <Dialog title="Invite member" still onClose={onClose}>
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
            {role === "guest" && <ProjectChecks projects={ordered} chosen={chosen} onChange={setChosen} />}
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
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const server = useServer();
  // A withdrawn row keeps its place while the page is up, so the next one does not slide under the pointer.
  const [withdrawn, setWithdrawn] = useState<readonly Invitation[]>([]);
  const [asking, setAsking] = useState<Invitation | null>(null);
  const [fault, setFault] = useState<{ id: string; words: string } | null>(null);
  const rows = [...list.filter((one) => !withdrawn.some((gone) => gone.id === one.id)), ...withdrawn].sort((a, b) => a.createdAt - b.createdAt);
  if (rows.length === 0) return <FormGroup><FormRow label={<Text tone="muted">No pending invitations.</Text>} /></FormGroup>;
  const run = async (one: Invitation, work: () => Promise<unknown>): Promise<boolean> => {
    const refused = await server(work);
    setFault(refused === null ? null : { id: one.id, words: refused });
    await onChanged();
    return refused === null;
  };
  const withdraw = async (one: Invitation): Promise<void> => {
    if (await run(one, () => store.client.withdrawInvitation(w, one.id))) setWithdrawn((held) => [...held, one]);
  };
  const again = (one: Invitation): void =>
    void run(one, async () => {
      const made: Invitation & { mailed?: boolean } = await store.client.invite(w, one.email, one.role, one.projects);
      toast("ok", made.mailed === true ? `A letter was sent to ${made.email}.` : "Invited again. No letter was sent: copy the link.");
    });
  return (
    <SettingsCard>
      {rows.map((one) => {
        const gone = withdrawn.some((held) => held.id === one.id);
        const words = gone ? "Withdrawn" : one.expired === true ? `${ROLE_NAME[one.role]} · Expired` : `${ROLE_NAME[one.role]} · Sent ${day(one.createdAt)} · Expires ${day(one.expiresAt)}`;
        return (
          <ListRow key={one.id} title={one.email} note={fault?.id === one.id ? <Text role="small" tone="danger">{fault.words}</Text> : words}>
            {!gone && (
              <>
                {one.expired === true ? (
                  <KitButton size="sm" kind="quiet" onClick={() => again(one)}>Invite again</KitButton>
                ) : (
                  <KitButton size="sm" kind="quiet" onClick={() => copy(shareable(href.invite(one.id)), "Link")}>Copy link</KitButton>
                )}
                <IconButton icon={X} label={`Withdraw the invitation to ${one.email}`} size="sm" onClick={() => (one.expired === true ? void withdraw(one) : setAsking(one))} />
              </>
            )}
          </ListRow>
        );
      })}
      {asking !== null && (
        <ConfirmAct title="Withdraw the invitation?" words={`${asking.email} can no longer join by it.`} act="Withdraw" onAct={() => void withdraw(asking)} onClose={() => setAsking(null)} />
      )}
    </SettingsCard>
  );
}

const LIVES = [
  { value: "24", label: "1 day" },
  { value: "168", label: "7 days" },
  { value: "720", label: "30 days" },
  { value: "never", label: "Never expires" },
];
const USES = [
  { value: "1", label: "One use" },
  { value: "10", label: "10 uses" },
  { value: "any", label: "Any number of uses" },
];

export function useShareLink(may: boolean): { link: Link | null; set: (link: Link | null) => void; load: () => Promise<void> } {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [link, set] = useState<Link | null>(null);
  const load = useCallback(async (): Promise<void> => {
    if (may) await store.act(async (id) => set((await store.client.links(id))[0] ?? null));
  }, [store, may]);
  useEffect(() => void load(), [load, w, state.peopleTick]);
  return { link, set, load };
}

/** One live link to a workspace; a new one ends the old. */
export function ShareLink({ held }: { held: ReturnType<typeof useShareLink> }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const server = useServer();
  const { link } = held;
  const [role, setRole] = useState<Role>("member");
  const [hours, setHours] = useState("168");
  const [uses, setUses] = useState("any");
  const [asking, setAsking] = useState<"revoke" | "replace" | null>(null);
  const [fault, setFault] = useState<string | null>(null);

  const spent = link !== null && ((link.expiresAt !== null && link.expiresAt <= Date.now()) || link.usesLeft === 0);
  const make = async (): Promise<void> =>
    setFault(await server(async () => held.set(await store.client.createLink(w, { role, ...(hours !== "never" && { hours: Number(hours) }), ...(uses !== "any" && { uses: Number(uses) }) }))));
  const revoke = async (): Promise<void> => {
    setFault(await server(() => store.client.revokeShareLink(w)));
    await held.load();
  };
  const picker = <T extends string>(label: string, items: readonly { value: T; label: string }[], value: T, onChange: (next: T) => void): ReactNode => (
    <FormRow label={label}>
      <QuietPick label={label} items={items} value={value} onChange={onChange} trigger={<span>{items.find((one) => one.value === value)?.label}</span>} align="right" look="words" />
    </FormRow>
  );

  return (
    <Stack gap="l">
      {link !== null && (
        <FormGroup {...(spent && { note: "This link no longer works." })}>
            {!spent && (
              <FormRow label={<span className="block truncate font-mono text-xs">{shareable(href.join(link.code))}</span>}>
                <CopyButton value={shareable(href.join(link.code))} label="the link" />
              </FormRow>
            )}
            <FormRow label="Joins as" value={ROLE_NAME[link.role]} />
            <FormRow label="Expires" value={link.expiresAt === null ? "Never" : day(link.expiresAt)} />
            {link.usesLeft !== null && <FormRow label="Uses left" value={String(link.usesLeft)} />}
            <FormRow kind="act" label={<Text tone="danger">Revoke link</Text>} onPress={() => setAsking("revoke")} />
        </FormGroup>
      )}
      <SettingsGroup {...(link !== null && { title: "New link" })}>
        <FormGroup {...(fault !== null && { note: fault })}>
          {picker<Role>("Role", roleItems(["admin", "member"]), role, setRole)}
          {picker("Lifetime", LIVES, hours, setHours)}
          {picker("Uses", USES, uses, setUses)}
          <FormRow kind="act" label={link === null ? "Create link" : "Replace link"} onPress={() => (link === null ? void make() : setAsking("replace"))} />
        </FormGroup>
      </SettingsGroup>
      {asking === "revoke" && <ConfirmAct title="Revoke the link?" words="Nobody can join by it any more." act="Revoke" onAct={() => void revoke()} onClose={() => setAsking(null)} />}
      {asking === "replace" && <ConfirmAct title="Replace the link?" words="The old link stops working." act="Replace" onAct={() => void make()} onClose={() => setAsking(null)} />}
    </Stack>
  );
}
