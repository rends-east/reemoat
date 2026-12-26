import { Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { AdminUserRow } from "../../cp.js";
import { adminMayInvite } from "../../instance.js";
import { machineLimitChangeNotice, machineLimitProblem } from "../../quota.js";
import { Badge, Button, RowAction, RowMenu } from "../../ui/bits";
import { CHECKBOX } from "../../ui/kit/Field";
import { toast } from "../../ui/Toast";
import type { CreatedUser, Me } from "../../wire.js";
import { PersonAvatar } from "../parts.js";
import { Section } from "../people/TeamPage.js";
import { Ask, Pending, ROW, Secret, TextField, useAccountApi, useLoad, useRefusal } from "./bits.js";
import { findPeople, personActs, personBadge, type PersonAct } from "./words.js";
import { ownedOf, SoleOwner, type Owned } from "./SoleOwner";

const ACT_LABEL: Record<PersonAct, string> = {
  limit: "Machine limit…", invite: "Resend invitation", reset: "Send a password reset link", twoFactorOff: "Turn off the second step", disable: "Switch off", enable: "Switch on", delete: "Delete",
};

export function People({ me }: { me: Me }): ReactNode {
  const api = useAccountApi();
  const refusal = useRefusal();
  const users = useLoad(() => api.users());
  const config = useLoad(() => api.config());
  const mail = adminMayInvite(config.data);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [asking, setAsking] = useState<{ act: "limit" | "delete" | "disable" | "twoFactorOff"; user: AdminUserRow } | null>(null);
  const [owned, setOwned] = useState<Owned[]>([]);
  const shown = findPeople(users.data ?? [], query);

  const now = (work: Promise<string>): void => {
    void work.then(
      (said) => {
        toast("ok", said);
        users.reload();
      },
      (cause: unknown) => {
        const words = refusal(cause);
        if (words !== null) toast("error", words);
      },
    );
  };
  const press = (act: PersonAct, user: AdminUserRow): void => {
    if (act === "limit" || act === "delete" || act === "disable" || act === "twoFactorOff") return setAsking({ act, user });
    if (act === "enable") return now(api.setDisabled(user.id, false).then(() => `${user.name} can sign in again.`));
    if (act === "reset") return now(api.sendReset(user.email ?? "").then(() => `A reset link was asked for ${user.email}.`));
    now(api.invite(user.id).then((answer) => (answer.mailQueued ? `Invitation sent to ${answer.email}.` : "Invitation not queued: check the mail settings.")));
  };

  return (
    <Section title="People" first>
      {users.data === null ? (
        <Pending of={users} />
      ) : (
        <>
          <div className="mb-2 flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <TextField label="Find a person" type="search" value={query} onChange={setQuery} placeholder="Name or email" />
            </div>
            <Button tone="primary" onClick={() => setAdding(true)}>Add person</Button>
          </div>
          {shown.length === 0 && <p className="py-3 text-sm text-muted">Nobody by that.</p>}
          <ul>
            {shown.map((user) => {
              const badge = personBadge(user, mail);
              const over = (user.machinesOverLimit ?? 0) > 0;
              return (
                <li key={user.id} className={`${ROW} flex-nowrap!`}>
                  <PersonAvatar id={user.id} name={user.name} size={28} />
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 items-center gap-1.5 text-sm">
                      <span className="min-w-0 truncate font-medium">{user.name}</span>
                      {user.id === me.id && <span className="shrink-0 text-2xs text-faint">you</span>}
                      {badge !== null && <Badge tone="strong">{badge}</Badge>}
                    </span>
                    <span className="block truncate text-2xs text-faint">{user.email ?? "No address"}</span>
                  </span>
                  <span className={`shrink-0 text-xs tabular-nums ${over ? "font-medium text-fg" : "text-muted"}`} title="Machines, of the limit">
                    {user.machines ?? 0}
                    {typeof user.machineLimit === "number" && ` of ${user.machineLimit}`}
                  </span>
                  <RowMenu label={`Actions for ${user.name}`}>
                    {(close) =>
                      personActs(user, me.id, mail).map((act) => (
                        <RowAction
                          key={act}
                          label={ACT_LABEL[act]}
                          danger={act === "delete"}
                          onClick={() => {
                            close();
                            press(act, user);
                          }}
                        />
                      ))
                    }
                  </RowMenu>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {adding && <Add me={me} canInvite={mail} onDone={users.reload} onClose={() => setAdding(false)} />}
      {asking?.act === "limit" && <Limit user={asking.user} onDone={users.reload} onClose={() => setAsking(null)} />}
      {asking?.act === "disable" && (
        <Ask
          title={`Switch off ${asking.user.name}?`}
          label="Switch off"
          onClose={() => setAsking(null)}
          run={async () => {
            await api.setDisabled(asking.user.id, true);
            toast("ok", `${asking.user.name} is switched off.`);
            setAsking(null);
            users.reload();
          }}
        >
          <p className="text-sm text-muted">Every sign-in of theirs ends and they cannot sign in until switched on again.</p>
        </Ask>
      )}
      {asking?.act === "twoFactorOff" && (
        <Ask
          title={`Turn off the second step for ${asking.user.name}?`}
          label="Turn off"
          onClose={() => setAsking(null)}
          run={async () => {
            await api.adminDisableSecondFactor(asking.user.id);
            toast("ok", `${asking.user.name} signs in without a second step now.`);
            setAsking(null);
            users.reload();
          }}
        >
          <p className="text-sm text-muted">For somebody locked out. Their authenticator, passkeys and recovery codes go, and every sign-in of theirs ends.</p>
        </Ask>
      )}
      {asking?.act === "delete" && (
        <Ask
          title={`Delete ${asking.user.name} for good?`}
          label="Delete"
          danger={Trash2}
          onClose={() => setAsking(null)}
          run={async () => {
            setOwned([]);
            const gone = await api.deleteUser(asking.user.id).catch((cause: unknown) => {
              setOwned(ownedOf(cause) ?? []);
              throw cause;
            });
            toast("ok", `${gone.name} is gone.`);
            setAsking(null);
            users.reload();
          }}
        >
          <p className="text-sm text-muted">Their sign-ins and keys go and their machines leave this server. This cannot be undone.</p>
          <SoleOwner workspaces={owned} onClose={() => setAsking(null)} />
        </Ask>
      )}
    </Section>
  );
}

function Add({ me, canInvite, onDone, onClose }: { me: Me; canInvite: boolean; onDone: () => void; onClose: () => void }): ReactNode {
  const api = useAccountApi();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [made, setMade] = useState<CreatedUser | null>(null);

  if (made !== null) {
    // With an address the server mails an invitation and no password ever exists.
    if (made.password !== undefined) return <Secret title={`Password for ${made.name}`} value={made.password} note="Shown once. They must change it at first sign-in." onClose={onClose} />;
    return (
      <Ask title="Invited" label="Done" run={async () => onClose()} onClose={onClose}>
        <p className="text-sm">{made.mailQueued === false ? "The invitation was not queued: check the mail settings." : `Invitation sent to ${made.email}.`}</p>
      </Ask>
    );
  }
  return (
    <Ask
      title="Add a person"
      label="Create"
      // Making an admin is proved: another admin may delete the one who made it.
      me={isAdmin ? me : null}
      ready={name.trim() !== ""}
      onClose={onClose}
      run={async (current) => {
        setMade(await api.createUser(name.trim(), isAdmin, canInvite ? email : undefined, current));
        onDone();
      }}
    >
      <TextField label="Name" value={name} onChange={setName} placeholder="ada" autoFocus />
      {canInvite && <TextField label="Email" type="email" value={email} onChange={setEmail} placeholder="ada@example.com" hint="Optional. Sends an invitation instead of a password." />}
      <label className="flex min-h-9 items-start gap-2 text-sm">
        <input type="checkbox" className={CHECKBOX} checked={isAdmin} onChange={(event) => setIsAdmin(event.target.checked)} />
        <span>
          Admin: manages this server, its mail and its people.
          <span className="block text-xs text-muted">Chosen now or never: identity cannot change it later.</span>
        </span>
      </label>
    </Ask>
  );
}

function Limit({ user, onDone, onClose }: { user: AdminUserRow; onDone: () => void; onClose: () => void }): ReactNode {
  const api = useAccountApi();
  const [draft, setDraft] = useState(String(user.machineLimit ?? ""));
  const own = user.machineLimitSource === "override";
  const problem = machineLimitProblem(draft);
  const next = draft.trim() === "" ? null : Number.parseInt(draft, 10);
  const fallback = user.machineLimitDefault;
  const target = next ?? fallback;
  const cost = problem === null && target !== undefined ? machineLimitChangeNotice(user.name, user.machines ?? 0, target) : null;
  return (
    <Ask
      title={`Machine limit for ${user.name}`}
      label="Save"
      ready={problem === null && (next !== null || own)}
      onClose={onClose}
      run={async () => {
        const answer = next === null ? await api.clearMachineLimit(user.id) : await api.setMachineLimit(user.id, next);
        const stopped = answer.suspended.length;
        toast("ok", stopped > 0 ? `${stopped} machine${stopped === 1 ? "" : "s"} stopped; raise the limit.` : "Saved.");
        onDone();
        onClose();
      }}
    >
      <TextField
        label="Machines"
        value={draft}
        onChange={setDraft}
        error={problem}
        hint={`Owns ${user.machines ?? 0}. Empty uses the server's default${fallback === undefined ? "" : `, ${fallback}`}.`}
        autoFocus
      />
      {cost !== null && <p role="alert" className="text-sm font-medium">{cost}</p>}
    </Ask>
  );
}
