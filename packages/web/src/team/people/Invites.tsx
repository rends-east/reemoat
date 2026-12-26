import { Copy, Link2 } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button, Dropdown, FIELD, Icon } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { useApp } from "../context";
import { copy, day, ProjectChecks, ROLE_NAME } from "../parts";
import { href, shareable } from "../route";
import type { Invitation, Link, Role } from "../types";
import { Section } from "./TeamPage";

/** A dropdown beside fields and buttons takes their height. */
const TALL = "flex [&>button]:min-h-11";

const roleItems = (roles: readonly Role[]) => roles.map((role) => ({ value: role, label: ROLE_NAME[role] }));

const INVITE_REFUSAL: Record<string, string> = {
  already_member: "That person is already a member.",
  already_invited: "That address is already invited.",
  bad_email: "That is not an email address.",
  invitation_rate_limited: "Too many invitations were sent lately. Try again later.",
};

export function Invitations(): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [list, setList] = useState<Invitation[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("member");
  const [chosen, setChosen] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<(Invitation & { mailed?: boolean }) | null>(null);

  const load = useCallback(async (): Promise<void> => {
    await store.act(async (id) => setList(await store.client.invitations(id)));
  }, [store]);
  useEffect(() => void load(), [load, w, state.peopleTick]);

  const submit = async (): Promise<void> => {
    setError(null);
    try {
      const invitation = await store.client.invite(w, email.trim(), role, role === "guest" ? chosen : undefined);
      setMade(invitation);
      setEmail("");
      await load();
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError((ApiError.isApiError(cause) ? INVITE_REFUSAL[cause.code] : undefined) ?? errorText(cause));
    }
  };
  const ready = email.trim() !== "" && (role !== "guest" || chosen.length > 0);

  return (
    <Section title="Invite by email">
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) void submit();
        }}
      >
        <div className="flex flex-wrap gap-2">
          <input {...VERBATIM_FIELD} type="email" value={email} onChange={(event) => setEmail(event.target.value)} aria-label="Email address" placeholder="name@example.com" className={`min-w-0 flex-1 basis-48 ${FIELD}`} />
          <Dropdown<Role> className={TALL} label="Role" items={roleItems(["admin", "member", "guest"])} value={role} onChange={setRole} trigger={<span>{ROLE_NAME[role]}</span>} />
          <Button type="submit" tone="primary" disabled={!ready}>Invite</Button>
        </div>
        {role === "guest" && <ProjectChecks projects={state.projects} chosen={chosen} onChange={setChosen} />}
        {error !== null && <p role="alert" className="text-xs text-danger">{error}</p>}
      </form>
      {made !== null && (
        <div role="status" className="mt-2 rounded-md bg-raised px-3 py-2">
          {made.mailed === true ? (
            <p className="text-xs">A letter was sent to {made.email}.</p>
          ) : (
            <>
              <p className="text-xs">No letter was sent. Give {made.email} this link:</p>
              <CopyRow value={shareable(href.invite(made.id))} what="Link" />
            </>
          )}
        </div>
      )}
      {list.length > 0 && (
        <ul aria-label="Waiting invitations" className="mt-3 divide-y divide-edge rounded-lg border border-edge">
          {list.map((one) => (
            <li key={one.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
              <span className="min-w-0 flex-1 basis-40">
                <span className="block truncate text-sm">{one.email}</span>
                <span className="block text-xs text-muted">{ROLE_NAME[one.role]} · waits until {day(one.expiresAt)}</span>
              </span>
              <span className="ml-auto flex gap-1">
                <Button size="sm" tone="ghost" onClick={() => copy(shareable(href.invite(one.id)), "Link")}>
                  <Icon as={Copy} size={13} />
                  Copy link
                </Button>
                <Button
                  size="sm"
                  tone="ghost"
                  onClick={() =>
                    void store.act((id) => store.client.withdrawInvitation(id, one.id)).then(() => {
                      if (made?.id === one.id) setMade(null);
                      return load();
                    })
                  }
                >
                  Withdraw
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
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
    <Section title="Invite link">
      {link !== null && (
        <div className="mb-3 rounded-lg border border-edge px-3 py-2">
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
        <Button
          onClick={() =>
            void store.act(async (id) => setLink(await store.client.createLink(id, { role, ...(hours !== "" && { hours: Number(hours) }), ...(uses !== "" && { uses: Number(uses) }) })))
          }
        >
          <Icon as={Link2} size={14} />
          {link === null ? "Create link" : "Replace link"}
        </Button>
      </div>
    </Section>
  );
}
