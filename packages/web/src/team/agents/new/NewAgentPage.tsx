import { Sparkles, X, ArrowLeft, RotateCw } from "lucide-react";
import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import { ApiError, errorText } from "../../../http";
import { IconButton, Skeleton } from "../../../ui/bits";
import { Empty, Button as KitButton, Foot, FormGroup, FormRow, Inline, Stack, Steps, Text, toast, BackSign } from "@reemoat/ui";
import { useApp } from "../../context";
import { go, href, newAgentFrom } from "../../route";
import { isForChat, landInChat } from "../../chat/forChat";
import { NEED_AGENT } from "../../first";
import { ago } from "../../parts";
import { PageHeader } from "../../shell/PageHeader";
import type { Agent, AgentDetail } from "../../types";
import { imageUrl } from "../Avatar";
import { AvatarFace } from "../AvatarPicker";
import { useExtras } from "../extras";
import {
  accessOf,
  AGENT_REFUSALS,
  copyOf,
  createInput,
  EMPTY_FIELDS,
  type Copy,
  type Fields,
} from "../model";
import { draftOf, type BuilderSession } from "../builder";
import { AgentForm } from "./AgentForm";
import { carried, makeAgent } from "./create";
import { agentDraftKey, readFormDraft, writeFormDraft, written } from "./formDraft";
import { keep, leaving, removeLater } from "./removals";
import { StepDone } from "./StepDone";
import { StepWhere, type Unfinished } from "./StepWhere";
import { aboutProblems, arrivedMachine, firstMachine, pickMachine, pickRuntime, usableMachines, whereProblems, withMachine, type Draft, type Step } from "./steps";
import { entered } from "../../enter";

const toTeam = (): void => go(href.page("team", "agents"));
const toChat = (): void => go(href.section("chat"));

export const BUILDER_REFUSALS: Record<string, string> = {
  machine_offline: "That machine is offline. A conversation needs it.",
  machine_outdated: "That machine runs an older reemoat. Update it to write with AI.",
  too_many_drafts: "There are too many unfinished conversations. Delete one first.",
};

type Read = AgentDetail | "gone" | { failed: string } | null;

export function NewAgentPage({ sub }: { sub: string | undefined }): ReactNode {
  const { on, copy, squad } = newAgentFrom(sub);
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [read, setRead] = useState<Read>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (copy === undefined) return;
    let live = true;
    store.client.agent.get(w, copy).then(
      (agent) => live && setRead(agent),
      (cause) => {
        if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
        else if (live) setRead(ApiError.isApiError(cause) && (cause.status === 404 || cause.status === 403) ? "gone" : { failed: errorText(cause) });
      },
    );
    return () => {
      live = false;
    };
  }, [store, w, copy, attempt]);

  if (copy === undefined) return <Maker on={on} source={null} squadId={squad} />;
  if (read !== null && typeof read === "object" && "id" in read) return <Maker on={on} source={read} />;
  return (
    <Frame title="Duplicate agent">
      {read === null ? (
        <Skeleton rows={4} />
      ) : read === "gone" ? (
        <Empty page act={{ icon: ArrowLeft, label: "Go to agents", onPress: () => go(href.page("team", "agents")), fill: true }}>There is no such agent here, or you may not copy it</Empty>
      ) : (
        <Empty page act={{ icon: RotateCw, label: "Try again", onPress: () => setAttempt(attempt + 1), fill: true }}>{read.failed}</Empty>
      )}
    </Frame>
  );
}

function Frame({
  title,
  nav,
  strip,
  heading,
  back,
  headingAct,
  scroller,
  headingRef,
  onSubmit,
  foot,
  alert,
  onClose = toTeam,
  children,
}: {
  onClose?: () => void;
  title: string;
  nav?: ReactNode;
  strip?: ReactNode;
  heading?: string;
  back?: (() => void) | undefined;
  headingAct?: ReactNode;
  scroller?: RefObject<HTMLDivElement | null>;
  headingRef?: RefObject<HTMLHeadingElement | null>;
  onSubmit?: (event: FormEvent) => void;
  foot?: ReactNode;
  alert?: string | null;
  children: ReactNode;
}): ReactNode {
  return (
    <>
      <PageHeader title={<span className="truncate">{title}</span>} back={<IconButton icon={X} label="Close" size="bar" onClick={onClose} />}>
        {nav}
      </PageHeader>
      <form noValidate onSubmit={onSubmit} onKeyDown={entered} className="flex min-h-0 flex-1 flex-col">
        <div ref={scroller} data-room="" className="relative min-h-0 flex-1 overflow-y-auto [--pane-pad:0px]">
          <div className="mx-auto w-full max-w-3xl px-bar-4 pt-6 pb-4 sm:px-bar-8">
            <Stack gap="s">
              {strip}
              {heading !== undefined && (
                <Inline gap="s" justify="between">
                  <Inline gap="xs">
                    {back !== undefined && <BackSign onPress={back} />}
                    <h1 ref={headingRef} tabIndex={-1} className="text-xl font-semibold outline-none wrap-anywhere">
                      {heading}
                    </h1>
                  </Inline>
                  {headingAct}
                </Inline>
              )}
              {children}
              {alert != null && <Text role="small" tone="danger" as="p">{alert}</Text>}
              {foot}
            </Stack>
          </div>
        </div>
      </form>
    </>
  );
}

function Maker({ on, source, squadId }: { on: string | undefined; source: AgentDetail | null; squadId?: string | undefined }): ReactNode {
  const squadName = useApp().state.squads.find((one) => one.id === squadId)?.name;
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const usable = usableMachines(state.machines);
  const [copy] = useState<Copy | null>(() => (source === null ? null : copyOf(source, state.agents.map((one) => one.name), usable)));
  const sourceImage = source?.avatar != null && "image" in source.avatar;
  const copying = source !== null;
  const [step, setStep] = useState<Step>(1);
  const slot = agentDraftKey(w, state.me?.id ?? "");
  const [held] = useState(() => (source === null ? readFormDraft(slot) : null));
  const fresh = (): Draft => ({
    fields: withMachine({ ...EMPTY_FIELDS }, firstMachine(usable, on)),
    who: { choice: "me", people: [] },
    skills: [],
    approved: [],
    upload: null,
    keepSource: sourceImage,
  });
  const [draft, setDraft] = useState<Draft>(() => {
    if (copy !== null) return { ...fresh(), fields: copy.fields };
    if (held === null) return fresh();
    const own = usable.find((one) => one.id === (on ?? held.fields.machineId)) ?? firstMachine(usable, on);
    return { ...fresh(), fields: own === undefined ? held.fields : pickMachine(held.fields, own), who: held.who, skills: held.skills };
  });
  const writtenAt = useRef(held?.at ?? Date.now());
  const gone = useRef(false);
  const suggested = useRef(false);
  const [sessions, setSessions] = useState<BuilderSession[]>([]);
  const [, setShownAt] = useState(0);
  const [tried, setTried] = useState({ where: false, about: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lacking, setLacking] = useState<{ machineId: string; ids: string[] } | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [made, setMade] = useState<Agent | null>(null);
  const [looked, setLooked] = useState(0);
  const [forChat] = useState(() => isForChat(w) && !copying && squadId === undefined);
  const scroller = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const picture = useRef(draft.upload);
  picture.current = draft.upload;
  const extras = useExtras(copying ? source?.id : undefined);

  const { fields, who, approved, upload, skills } = draft;
  const machine = usable.find((one) => one.id === fields.machineId);
  const access = accessOf(who.choice, who.people);
  const where = whereProblems(fields, machine);
  const about = aboutProblems(fields, access);
  const patch = (next: Partial<Draft>): void => setDraft((was) => ({ ...was, ...next }));
  const change = (next: Partial<Fields>): void => {
    if (next.name !== undefined) setNameError(null);
    setError(null);
    setDraft((was) => ({ ...was, fields: { ...was.fields, ...next } }));
  };

  useEffect(() => {
    setDraft((was) => {
      const own = usable.find((one) => one.id === was.fields.machineId);
      if (own === undefined) {
        const next = firstMachine(usable, on);
        if (next === undefined) return was;
        return { ...was, fields: was.fields.machineId === "" ? arrivedMachine(was.fields, next) : withMachine({ ...was.fields, machineId: "", harness: "" }, next) };
      }
      if (own.harnesses.some((one) => one.id === was.fields.harness) || own.harnesses.length === 0 || (was.fields.harness === "" && own.harnesses.length > 1)) return was;
      return { ...was, fields: withMachine({ ...was.fields, harness: "" }, own) };
    });
  }, [state.machines]);

  useEffect(() => () => {
    if (picture.current !== null) URL.revokeObjectURL(picture.current.url);
  }, []);

  useEffect(() => {
    if (copying || gone.current) return;
    writtenAt.current = Date.now();
    writeFormDraft(slot, { fields, who, skills, ...(draft.bare === true && { bare: true }) });
  }, [fields, who, skills, draft.bare]);

  useEffect(() => {
    let live = true;
    store.client.builder.list(w).then(
      (list) => live && setSessions(list),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [store, w]);

  useEffect(() => {
    if (step !== 2 || copying || suggested.current || draft.bare === true || fields.emoji !== "" || upload !== null) return;
    suggested.current = true;
    store.client.builder.suggestEmoji(w).then(
      (emoji) => setDraft((was) => (was.fields.emoji === "" && was.upload === null && was.bare !== true ? { ...was, fields: { ...was.fields, emoji } } : was)),
      () => {},
    );
  }, [step]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
    const landing = step === 2 ? scroller.current?.querySelector<HTMLElement>("textarea") : (scroller.current?.querySelector<HTMLElement>("[data-add-machine] button") ?? heading.current);
    landing?.focus({ preventScroll: true });
  }, [step, usable.length === 0]);

  useEffect(() => {
    if (looked > 0) scroller.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [looked]);

  const drop = (): void => {
    if (upload !== null) URL.revokeObjectURL(upload.url);
  };

  const face: Agent = {
    id: draft.keepSource && fields.emoji === "" && source !== null ? source.id : "new",
    name: made?.name ?? (fields.name.trim() || (machine?.harnesses.find((one) => one.id === fields.harness)?.name ?? "Agent")),
    machineId: fields.machineId,
    harness: fields.harness,
    cwd: "",
    instructions: "",
    online: true,
    busy: false,
    avatar: fields.emoji.trim() !== "" ? { emoji: fields.emoji.trim() } : draft.keepSource && sourceImage ? (source?.avatar ?? null) : null,
  };

  const create = async (): Promise<void> => {
    if (access === null) return;
    setBusy(true);
    setError(null);
    setNameError(null);
    const input = { ...createInput(fields, access, copying ? copy?.args : undefined), ...(skills.length > 0 && { skills }), ...(squadId !== undefined && { squadId }) };
    const answer = await makeAgent(store, w, input, upload?.file ?? null);
    if (answer === null || !("agent" in answer)) {
      setBusy(false);
      if (answer !== null && "nameTaken" in answer) {
        setNameError(answer.nameTaken);
        setLooked((n) => n + 1);
      } else if (answer !== null) {
        setError(answer.refused);
        if (answer.lacking !== undefined) setLacking({ machineId: fields.machineId, ids: answer.lacking });
      }
      return;
    }
    const { agent } = answer;
    gone.current = true;
    writeFormDraft(slot, null);
    if (upload === null && copying && source !== null && draft.keepSource && sourceImage && fields.emoji === "") {
      await store.act(async (to) => store.client.agent.putAvatar(to, agent.id, await store.client.agent.avatar(to, source.id)));
    }
    if (copying) for (const one of extras) if (!one.asks || approved.includes(one.key)) await store.act((to) => one.give(to, agent.id));
    await store.refreshAgents();
    if (squadId !== undefined) await store.loadSquads();
    if (forChat) return landInChat(agent.id);
    setMade(agent);
    setStep(3);
    setBusy(false);
  };

  const talk = async (): Promise<void> => {
    if (machine === undefined || fields.harness === "") return setStep(1);
    setBusy(true);
    setError(null);
    try {
      const session = await store.client.builder.create(w, { machineId: fields.machineId, harness: fields.harness, ...(fields.model !== "" && { model: fields.model }) });
      const face_ = draft.bare === true ? { emoji: "" } : fields.emoji !== "" ? { emoji: fields.emoji } : null;
      const bareFields = { ...face_, ...(fields.effort !== "" && { effort: fields.effort }) };
      const carry = written(fields, skills) ? draftOf({ fields, who, skills, ...(draft.bare === true && { bare: true }) }) : Object.keys(bareFields).length === 0 ? null : { fields: bareFields };
      if (carry !== null) await store.client.builder.putDraft(w, session.id, carry);
      if (upload !== null) {
        carried.set(session.id, upload);
        picture.current = null;
      }
      gone.current = true;
      writeFormDraft(slot, null);
      go(href.builder(session.id));
    } catch (cause) {
      setBusy(false);
      if (ApiError.isApiError(cause) && cause.status === 401) return store.signedOut();
      setError((ApiError.isApiError(cause) ? (BUILDER_REFUSALS[cause.code] ?? AGENT_REFUSALS[cause.code]) : undefined) ?? errorText(cause));
    }
  };

  const submit = (event: FormEvent): void => {
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    if (busy) return;
    if (step === 1) {
      if (Object.keys(where).length > 0) {
        setTried({ ...tried, where: true });
        setLooked((n) => n + 1);
        return;
      }
      setStep(2);
    } else if (step === 2) {
      if (Object.keys(about).length > 0) {
        setTried({ ...tried, about: true });
        setLooked((n) => n + 1);
        return;
      }
      void create();
    } else if (made !== null) go(href.agent(made.id));
  };

  const pickById = (id: string): void => {
    const next = usable.find((one) => one.id === id);
    if (next === undefined) return;
    setDraft((was) => ({ ...was, fields: was.fields.machineId === "" ? arrivedMachine(was.fields, next) : pickMachine(was.fields, next) }));
  };

  const whereWords = (machineId: string, harness: string, at: number): string => {
    const own = usable.find((one) => one.id === machineId);
    return [own?.harnesses.find((one) => one.id === harness)?.name ?? harness, own?.name ?? "A machine that is gone", ago(at)].join(" · ");
  };

  const forget = (): void => {
    const was = draft;
    drop();
    setDraft(fresh());
    setTried({ where: false, about: false });
    toast("ok", "Draft deleted", { label: "Undo", onPress: () => setDraft({ ...was, upload: null }) });
  };

  const discard = (session: BuilderSession): void => {
    removeLater(session.id, () => store.client.builder.remove(w, session.id));
    setShownAt((n) => n + 1);
    toast("ok", "Draft deleted", {
      label: "Undo",
      onPress: () => {
        keep(session.id);
        setShownAt((n) => n + 1);
      },
    });
  };

  const drafts: Unfinished[] = [
    ...(!copying && written(fields, skills)
      ? [{ key: "form", name: fields.name.trim() || "No name yet", where: whereWords(fields.machineId, fields.harness, writtenAt.current), href: href.newAgent(), onOpen: () => setStep(2), onRemove: forget }]
      : []),
    ...sessions
      .filter((one) => !leaving(one.id))
      .map((one) => ({
        key: one.id,
        name: one.draft?.fields?.name?.trim() || one.title || "No name yet",
        where: whereWords(one.machineId, one.harness, one.updatedAt),
        href: href.builder(one.id),
        onOpen: () => go(href.builder(one.id)),
        onRemove: () => discard(one),
      })),
  ];

  const title = copying && source !== null ? `Duplicate ${source.name}` : forChat ? NEED_AGENT.head : "New agent";

  const runtime = machine?.harnesses.find((one) => one.id === fields.harness)?.name ?? "";
  const whereFilled = fields.harness === "" ? 0 : 1;
  const aboutFilled = [fields.name, fields.description, fields.instructions].filter((one) => one.trim() !== "").length / 3;

  return (
    <Frame
      title={title}
      {...(forChat && { onClose: toChat })}
      strip={<Steps at={step - 1} steps={[{ name: "Where it runs", filled: whereFilled }, { name: "About it", filled: aboutFilled }]} onGo={(index) => setStep((index + 1) as Step)} />}
      heading={step === 1 ? "Where should it run?" : step === 2 ? "Who is it?" : `${made?.name ?? "The agent"} is ready`}
      back={step === 2 ? () => setStep(1) : undefined}
      headingAct={step === 2 && !copying && squadId === undefined ? <KitButton icon={Sparkles} busy={busy} onClick={() => void talk()}>Let AI write it</KitButton> : undefined}
      scroller={scroller}
      headingRef={heading}
      onSubmit={submit}
      alert={step === 2 ? error : null}
      foot={
        <Fragment key={step}>
          <Foot>
            {step === 1 ? (
              <KitButton wide kind="primary" type="submit" disabled={usable.length === 0}>Next</KitButton>
            ) : step === 2 ? (
              <KitButton wide kind="finish" type="submit" disabled={about.name !== undefined || about.who !== undefined} busy={busy}>Create agent</KitButton>
            ) : (
              <KitButton wide kind="primary" type="submit">Open {made?.name}</KitButton>
            )}
          </Foot>
        </Fragment>
      }
    >
      {step === 1 && (
        <StepWhere
          fields={fields}
          usable={usable}
          problems={tried.where ? where : {}}
          drafts={drafts}
          onRuntime={(next, harness) => setDraft((was) => ({ ...was, fields: pickRuntime(pickMachine(was.fields, next), harness) }))}
          onAdded={pickById}
        />
      )}
      {step === 2 && squadName !== undefined && (
        <FormGroup>
          <FormRow label="Squad" value={squadName} />
        </FormGroup>
      )}
      {step === 2 && (
        <AgentForm
          draft={draft}
          face={face}
          has={upload !== null || fields.emoji !== "" || (draft.keepSource && sourceImage)}
          problems={about}
          nameError={nameError}
          tried={tried.about}
          autoFocus
          extras={copying ? extras : []}
          source={copying && source !== null && copy !== null ? { name: source.name, argsLeft: copy.argsLeft } : null}
          onFields={change}
          onWho={(next) => patch({ who: next })}
          {...(lacking?.machineId === fields.machineId && { lacking: lacking.ids })}
          onSkills={(next) => patch({ skills: next })}
          onApproved={(next) => patch({ approved: next })}
          onEmoji={(emoji) => {
            drop();
            setDraft((was) => ({ ...was, upload: null, keepSource: false, bare: false, fields: { ...was.fields, emoji } }));
          }}
          onImage={(file) => {
            drop();
            setDraft((was) => ({ ...was, upload: { file, url: imageUrl(file) }, keepSource: false, bare: true, fields: { ...was.fields, emoji: "" } }));
          }}
          onRemove={() => {
            drop();
            setDraft((was) => ({ ...was, upload: null, keepSource: false, bare: true, fields: { ...was.fields, emoji: "" } }));
          }}
        />
      )}
      {step === 3 && made !== null && (
        <StepDone
          agent={made}
          face={<AvatarFace agent={face} upload={upload?.url ?? null} size={56} />}
          words={`Runs on ${runtime} on ${machine?.name ?? "its machine"}${machine?.online === false ? ". It starts when the machine is back." : ""}`}
        />
      )}
    </Frame>
  );
}
