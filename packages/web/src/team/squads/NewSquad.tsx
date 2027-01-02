import { Blocks, Button, Foot, FootActs, Form, FormGroup, FormRow, IconButton, Inline, Input, QuietPick, Text, TextArea } from "@reemoat/ui";
import { ArrowLeft, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { refusedWords } from "../ties";
import { AgentAvatar, imageUrl } from "../agents/Avatar";
import { AvatarPicker } from "../agents/AvatarPicker";
import { readDraft, writeDraft } from "../board/draft";
import { useApp } from "../context";
import { DocText } from "../editor/DocText";
import { formReset, PageBody, PersonAvatar } from "../parts";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { Trail } from "../shell/Trail";
import { SquadFace } from "./Face";
import { agentChoices, memberChoices, personName, RoutingChoice } from "./parts";
import type { Routing, SquadMember } from "./types";
import { addable, memberKey } from "./words";

interface Kept {
  name: string;
  description: string;
  instructions: string;
  routing: Routing;
  leaderId: string;
  emoji: string;
  members: SquadMember[];
}

const BLANK: Kept = { name: "", description: "", instructions: "", routing: "leader", leaderId: "", emoji: "", members: [] };

export function NewSquad(): ReactNode {
  const { store, state, ui } = useApp();
  const w = state.workspace?.id ?? "";
  const key = `reemoat.team.draft.squad.${w}.${state.me?.id ?? ""}`;
  const [value, setValue] = useState<Kept>(() => ({ ...BLANK, ...readDraft<Kept>(key) }));
  const [dirty, setDirty] = useState(() => readDraft(key) !== null);
  const [upload, setUpload] = useState<{ file: File; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const gone = useRef(false);
  const picture = useRef(upload);
  picture.current = upload;
  useEffect(() => () => void (picture.current !== null && URL.revokeObjectURL(picture.current.url)), []);
  useEffect(() => {
    if (dirty && !gone.current) writeDraft(key, value);
  }, [key, value, dirty]);
  const change = (patch: Partial<Kept>): void => {
    setDirty(true);
    setError(null);
    setValue((held) => ({ ...held, ...patch }));
  };

  const agentOf = (id: string) => state.agents.find((one) => one.id === id);
  const members = value.members.filter((one) => (one.type === "agent" ? agentOf(one.id) !== undefined && one.id !== value.leaderId : state.members.some((other) => other.userId === one.id)));
  const leader = agentOf(value.leaderId);
  const spare = addable({ members: [...members, { type: "agent", id: value.leaderId, role: "" }] }, state.agents, state.members);
  const spares = memberChoices(spare);
  const problem = value.name.trim() === "" || leader === undefined;

  const create = async (): Promise<void> => {
    if (w === "" || problem || busy) return;
    setBusy(true);
    setError(null);
    try {
      const made = await store.client.squads.create(w, {
        name: value.name.trim(),
        description: value.description,
        instructions: value.instructions,
        routing: value.routing,
        leaderId: value.leaderId,
        ...(value.emoji !== "" && { emoji: value.emoji }),
        members: members.map((one) => ({ ...one, role: one.role.trim() })),
      });
      gone.current = true;
      writeDraft(key, null);
      if (upload !== null) await store.act((to) => store.client.squads.putAvatar(to, made.id, upload.file));
      await store.loadSquads();
      go(href.squad(made.id));
    } catch (cause) {
      setBusy(false);
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(refusedWords(cause));
    }
  };

  const form = useRef<HTMLDivElement>(null);
  const changed = upload !== null || JSON.stringify(value) !== JSON.stringify(BLANK);
  const reset = (): void => {
    const before = { value, dirty, upload };
    writeDraft(key, null);
    setDirty(false);
    setValue(BLANK);
    setUpload(null);
    setError(null);
    form.current?.querySelector<HTMLInputElement>('input[aria-label="Name"]')?.focus();
    formReset(() => {
      setDirty(before.dirty);
      setValue(before.value);
      setUpload(before.upload);
    });
  };

  const drop = (): void => {
    if (upload !== null) URL.revokeObjectURL(upload.url);
    setUpload(null);
  };

  return (
    <>
      <PageHeader
        title={
          <Trail parent="Squads" to={href.page("team", "squads")}>
            <span className="truncate">New squad</span>
          </Trail>
        }
        back={<IconButton icon={ArrowLeft} label="All squads" size="compact" onClick={() => go(href.page("team", "squads"))} />}
      />
      <PageBody blocks>
        <Form onSubmit={() => void create()}>
          <div ref={form}>
          <Blocks>
            <FormGroup>
              <FormRow label="Picture">
                <AvatarPicker
                  face={<SquadFace upload={upload?.url ?? null} squad={{ id: "new", emoji: value.emoji, avatar: null }} size={48} />}
                  has={upload !== null || value.emoji !== ""}
                  onEmoji={(emoji) => {
                    drop();
                    change({ emoji });
                  }}
                  onImage={(file) => {
                    drop();
                    setUpload({ file, url: imageUrl(file) });
                    change({ emoji: "" });
                  }}
                  onRemove={() => {
                    drop();
                    change({ emoji: "" });
                  }}
                />
              </FormRow>
              <FormRow label="Name" field={<Input bare verbatim autoFocus label="Name" placeholder="Name this squad…" maxLength={120} value={value.name} onChange={(name) => change({ name })} />} />
              <FormRow label="Description" field={<TextArea bare verbatim rows={1} label="Description" maxLength={2000} placeholder="What it is for" value={value.description} onChange={(description) => change({ description })} />} />
            </FormGroup>
            <FormGroup title="Members">
              <FormRow label="Leader">
                <QuietPick
                  label="Leader"
                  search
                  items={state.agents.some((one) => one.archived !== true) ? agentChoices(state.agents) : [{ value: "new", label: "New agent…" }]}
                  value={leader === undefined ? null : leader.id}
                  onChange={(leaderId) => (leaderId === "new" ? ui.newAgent() : change({ leaderId }))}
                  align="right"
                  look="words"
                  trigger={leader === undefined ? <Text tone="faint">Choose an agent</Text> : <Inline gap="xs" wrap={false}><AgentAvatar agent={leader} size={20} /><span className="truncate">{leader.name}</span></Inline>}
                />
              </FormRow>
              {members.map((one) => {
                const agent = one.type === "agent" ? agentOf(one.id) : undefined;
                const name = one.type === "agent" ? (agent?.name ?? "") : personName(state.members.find((other) => other.userId === one.id));
                return (
                  <FormRow
                    key={memberKey(one)}
                    marker={false}
                    label={
                      <Inline gap="xs" wrap={false}>
                        {agent === undefined ? <PersonAvatar name={name} size={20} /> : <AgentAvatar agent={agent} size={20} />}
                        <span className="truncate" title={name}>{name}</span>
                      </Inline>
                    }
                    field={<Input bare verbatim label={`Role of ${name}`} placeholder="Role" maxLength={200} value={one.role} onChange={(role) => change({ members: members.map((other) => (other === one ? { ...one, role } : other)) })} />}
                  >
                    <IconButton icon={X} label={`Remove ${name}`} size="sm" onClick={() => change({ members: members.filter((other) => other !== one) })} />
                  </FormRow>
                );
              })}
              {spares.length > 0 && (
                <FormRow
                  marker={false}
                  label={
                    <QuietPick
                      label="Add a member"
                      several
                      search
                      items={spares}
                      value={null}
                      onChange={(chosen) => {
                        const [type = "", ...rest] = chosen.split(":");
                        change({ members: [...members, { type: type as SquadMember["type"], id: rest.join(":"), role: "" }] });
                      }}
                      trigger={<Text weight={500}>Add a member</Text>}
                    />
                  }
                />
              )}
            </FormGroup>
            <FormGroup title="Instructions">
              <FormRow whole label="Instructions" field={<DocText framed label="Instructions" most={16_000} placeholder="What every member should know" value={value.instructions} onChange={(instructions) => change({ instructions })} />} />
            </FormGroup>
            <RoutingChoice value={value.routing} onChange={(routing) => change({ routing })} />
            {error !== null && <Text role="small" tone="danger" as="p">{error}</Text>}
            <Foot>
              <Button wide kind="finish" type="submit" busy={busy} disabled={problem}>Create squad</Button>
            </Foot>
            <FootActs {...(changed && { cancel: { label: "Reset", onPress: reset } })} />
          </Blocks>
          </div>
        </Form>
      </PageBody>
    </>
  );
}
