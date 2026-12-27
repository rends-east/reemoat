import { Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { AdminUserRow } from "../../cp.js";
import { adminMayInvite } from "../../instance.js";
import { machineLimitChangeNotice, machineLimitProblem } from "../../quota.js";
import { Badge, FormGroup, FormRow, Inline, Switch, List, ListRow, RowActions, SearchInput, Stack, Text, type MenuItem } from "@reemoat/ui";
import { toast } from "../../ui/Toast";
import type { CreatedUser, Me } from "../../wire.js";
import { PersonAvatar } from "../parts.js";
import { Ask, Pending, Secret, TextField, TextRow, useAccountApi, useLoad, useRefusal } from "./bits.js";
import { findPeople, personActs, personBadge, type PersonAct } from "./words.js";
import { ownedOf, SoleOwner, type Owned } from "./SoleOwner";

const ACT_LABEL: Record<PersonAct, string> = {
  limit: "Machine limit…", invite: "Resend invitation", reset: "Send a password reset link", twoFactorOff: "Turn off the second step", disable: "Switch off", enable: "Switch on", delete: "Delete",
};

export function People({ me, adding, onAdding }: { me: Me; adding: boolean; onAdding: (on: boolean) => void }): ReactNode {
  const api = useAccountApi();
  const refusal = useRefusal();
  const users = useLoad(() => api.users());
  const config = useLoad(() => api.config());
  const mail = adminMayInvite(config.data);
  const [query, setQuery] = useState("");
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
    <>
      {users.data === null ? (
        <Pending of={users} />
      ) : (
        <>
          <Stack gap="s">
            <div className="w-full sm:w-64">
              <SearchInput label="Find a person" value={query} onChange={setQuery} placeholder="Name or email" />
            </div>
            {shown.length === 0 && <Text tone="muted" as="p">Nobody by that.</Text>}
            <List>
              {shown.map((user) => {
                const badge = personBadge(user, mail);
                const over = (user.machinesOverLimit ?? 0) > 0;
                return (
                  <ListRow
                    key={user.id}
                    lead={<PersonAvatar id={user.id} name={user.name} size={28} />}
                    title={
                      <Inline gap="xs">
                        <Text weight={500} truncate>{user.name}</Text>
                        {user.id === me.id && <Text role="caption" tone="faint">you</Text>}
                        {badge !== null && <Badge tone="strong">{badge}</Badge>}
                      </Inline>
                    }
                    note={user.email ?? "No address"}
                    menu={
                      <RowActions
                        label={`Actions for ${user.name}`}
                        items={personActs(user, me.id, mail).map((act): MenuItem => ({ kind: "act", label: ACT_LABEL[act], danger: act === "delete", onPick: () => press(act, user) }))}
                      />
                    }
                  >
                    <span title="Machines, of the limit">
                      <Text role="small" tone={over ? "fg" : "muted"} weight={over ? 500 : 400}>
                        {user.machines ?? 0}
                        {typeof user.machineLimit === "number" && ` of ${user.machineLimit}`}
                      </Text>
                    </span>
                  </ListRow>
                );
              })}
            </List>
          </Stack>
        </>
      )}
      {adding && <Add me={me} canInvite={mail} onDone={users.reload} onClose={() => onAdding(false)} />}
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
          <Text tone="muted" as="p">Every sign-in of theirs ends and they cannot sign in until switched on again.</Text>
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
          <Text tone="muted" as="p">For somebody locked out. Their authenticator, passkeys and recovery codes go, and every sign-in of theirs ends.</Text>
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
          <Text tone="muted" as="p">Their sign-ins and keys go and their machines leave this server. This cannot be undone.</Text>
          <SoleOwner workspaces={owned} onClose={() => setAsking(null)} />
        </Ask>
      )}
    </>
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
      <Ask title="Invited" label="Close" run={async () => onClose()} onClose={onClose}>
        <Text as="p">{made.mailQueued === false ? "The invitation was not queued: check the mail settings." : `Invitation sent to ${made.email}.`}</Text>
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
      <Stack gap="xs">
        <FormGroup {...(canInvite && { note: "Email is optional: with one, an invitation is sent instead of a password." })}>
          <TextRow label="Name" value={name} onChange={setName} placeholder="ada" autoFocus />
          {canInvite && <TextRow label="Email" type="email" value={email} onChange={setEmail} placeholder="ada@example.com" />}
        </FormGroup>
        <FormGroup note="Manages this server, its mail and its people. Chosen now or never: identity cannot change it later.">
          <FormRow label="Admin"><Switch label="Admin" on={isAdmin} onChange={setIsAdmin} /></FormRow>
        </FormGroup>
      </Stack>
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
        hint={`Owns ${user.machines ?? 0}. Empty uses the server's default ${fallback === undefined ? "" : `, ${fallback}`}.`}
        autoFocus
      />
      {cost !== null && <p role="alert"><Text weight={500}>{cost}</Text></p>}
    </Ask>
  );
}
