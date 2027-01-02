import { ArrowLeft, Monitor, RotateCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FocusEvent, type ReactNode } from "react";
import { Blocks, ActionMenu, Beside, Button, Confirm, Empty, Foot, HeadTabs, IconButton, Page, Pill, QuietPick, Skeleton, Stack, Text, toast, DeleteAct } from "@reemoat/ui";
import { ApiError, errorText } from "../../../http";
import { useChats } from "../../chat/box";
import { Conversation } from "../../chat/Conversation";
import { useApp } from "../../context";
import { useMedia } from "../../hooks";
import { go, href } from "../../route";
import { PageHeader } from "../../shell/PageHeader";
import type { Agent, Machine } from "../../types";
import { imageUrl } from "../Avatar";
import { AvatarFace } from "../AvatarPicker";
import { draftOf, formOf, heard, withField, type BuilderForm, type BuilderSession, type BuilderTold, type DraftKey } from "../builder";
import { accessOf, AGENT_REFUSALS, createInput, EMPTY_FIELDS } from "../model";
import { AgentForm, type Offered } from "./AgentForm";
import { isForChat, landInChat } from "../../chat/forChat";
import { NEED_AGENT } from "../../first";
import { carried, makeAgent } from "./create";
import { BUILDER_REFUSALS } from "./NewAgentPage";
import { StepDone } from "./StepDone";
import { aboutProblems, ownedBy, usableMachines, type Draft } from "./steps";

const EXAMPLES = ["Review our changes before they merge", "Summarise what changed each week", "Sort new tasks and ask what is unclear"];
const SAVE_MS = 600;
const LIT_MS = 1_800;

const ROW: Record<DraftKey, string> = { name: "Name", description: "Description", instructions: "Instructions", starters: "Starters", model: "Model", effort: "Effort", skills: "Skills", access: "Who may start it" };

const keyOfRow = (row: string): DraftKey | null =>
  /^(Label|Message) /.test(row) ? "starters" : ((Object.keys(ROW) as DraftKey[]).find((key) => ROW[key] === row) ?? null);

const said = (value: unknown): string => {
  if (typeof value === "string") return value === "" ? "Empty" : value;
  if (Array.isArray(value)) return `${value.length} from the chat`;
  return "Changed in the chat";
};

type Read = BuilderSession | "gone" | { failed: string } | null;

function Builder({ session, onSession }: { session: BuilderSession; onSession: (session: BuilderSession) => void }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const { aside, feeds, queues } = useChats(store.chat);
  const chat = aside.get(session.chatId);
  const narrow = useMedia("(max-width: 1023px)");
  const [tab, setTab] = useState<"chat" | "agent">("chat");
  const [dot, setDot] = useState(false);
  const [form, setForm] = useState<BuilderForm>(() => formOf(session.draft, { ...EMPTY_FIELDS, machineId: session.machineId, harness: session.harness, model: session.model ?? "", emoji: "" }));
  const [upload, setUpload] = useState<Draft["upload"]>(() => carried.get(session.id) ?? null);
  const [waiting, setWaiting] = useState<Partial<Record<DraftKey, unknown>>>({});
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lacking, setLacking] = useState<{ machineId: string; ids: string[] } | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [made, setMade] = useState<Agent | null>(null);
  const [lit, setLit] = useState<{ keys: DraftKey[]; n: number }>({ keys: [], n: 0 });
  const latest = useRef(form);
  latest.current = form;
  const focused = useRef<DraftKey | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unsaved = useRef(false);
  const sending = useRef<Promise<void>>(Promise.resolve());
  const told = useRef(false);
  const making = useRef(false);
  const gone = useRef(false);
  const rows = useRef<HTMLDivElement>(null);

  const usable = usableMachines(state.machines);
  const machine = usable.find((one) => one.id === session.machineId);
  const running = chat?.run != null || queues.get(session.chatId)?.head != null;
  const spoken = (feeds.get(session.chatId)?.messages.length ?? 0) > 0 || session.last !== null;

  useEffect(() => {
    void store.chat.refresh(session.chatId);
    carried.delete(session.id);
  }, [store, session.chatId]);

  const flush = useCallback((): Promise<void> => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    sending.current = sending.current.then(async () => {
      if (!unsaved.current || gone.current || making.current) return;
      unsaved.current = false;
      try {
        await store.client.builder.putDraft(w, session.id, draftOf(latest.current));
        told.current = false;
      } catch (cause) {
        unsaved.current = true;
        if (!told.current && !gone.current && !making.current) toast("error", errorText(cause));
        told.current = true;
      }
    });
    return sending.current;
  }, [store, w, session.id]);
  useEffect(() => () => void flush(), [flush]);
  useEffect(() => {
    if (state.live) void flush();
  }, [state.live, flush]);
  useEffect(() => {
    const back = (): void => void flush();
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, [flush]);

  const save = (next: BuilderForm): void => {
    latest.current = next;
    setForm(next);
    setError(null);
    unsaved.current = true;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), SAVE_MS);
  };

  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || form.bare === true || form.fields.emoji !== "" || upload !== null) return;
    asked.current = true;
    store.client.builder.suggestEmoji(w).then(
      (emoji) => {
        const now = latest.current;
        if (now.bare !== true && now.fields.emoji === "") save({ ...now, fields: { ...now.fields, emoji } });
      },
      () => {},
    );
  }, [store, w]);

  const onTold = useRef<(news: BuilderTold) => void>(() => {});
  onTold.current = (news) => {
    if (news.sessionId !== session.id) return;
    const answer = heard(latest.current, news.fields, focused.current);
    if (answer.changed.length > 0) save(answer.form);
    setWaiting((was) => {
      const next = { ...was, ...answer.waiting };
      for (const key of answer.changed) delete next[key];
      return next;
    });
    if (answer.changed.includes("name")) setNameError(null);
    if (answer.changed.length > 0 || Object.keys(answer.waiting).length > 0) {
      setLit((was) => ({ keys: answer.changed, n: was.n + 1 }));
      if (tab === "chat") setDot(true);
    }
  };
  useEffect(() => store.onBuilder((news) => onTold.current(news)), [store]);

  useEffect(() => {
    const found = lit.keys.flatMap((key) => [...(rows.current?.querySelectorAll<HTMLElement>(`[data-setting="${ROW[key]}"]`) ?? [])]);
    for (const row of found) row.setAttribute("data-lit", "");
    const off = setTimeout(() => found.forEach((row) => row.removeAttribute("data-lit")), LIT_MS);
    return () => {
      clearTimeout(off);
      found.forEach((row) => row.removeAttribute("data-lit"));
    };
  }, [lit]);

  const track = (event: FocusEvent): void => {
    const row = (event.target as HTMLElement).closest<HTMLElement>("[data-setting]");
    focused.current = row === null ? null : keyOfRow(row.dataset.setting ?? "");
  };

  const offered: Partial<Record<DraftKey, Offered>> = {};
  for (const [name, value] of Object.entries(waiting)) {
    const key = name as DraftKey;
    const drop = (): void => setWaiting((was) => ({ ...was, [key]: undefined }));
    offered[key] = waiting[key] === undefined ? undefined : {
      words: said(value),
      onUse: () => (save(withField(latest.current, key, value)), drop()),
      onKeep: () => (save(latest.current), drop()),
    };
  }

  const places = usable.filter((one) => one.online).flatMap((one) => one.harnesses.map((each) => ({ value: `${one.id}\u0000${each.id}`, label: [each.name, one.name, ownedBy(one)].filter(Boolean).join(" · ") })));
  const place = `${session.machineId}\u0000${session.harness}`;
  const runtime = machine?.harnesses.find((one) => one.id === session.harness)?.name ?? session.harness;
  const move = async (value: string): Promise<void> => {
    const [machineId = "", harness = ""] = value.split("\u0000");
    await flush();
    try {
      const next = await store.client.builder.patch(w, session.id, { machineId, harness });
      onSession(next);
      save({ ...latest.current, fields: { ...latest.current.fields, machineId, harness, model: "", effort: "" } });
    } catch (cause) {
      toast("error", (ApiError.isApiError(cause) ? (BUILDER_REFUSALS[cause.code] ?? MOVE_REFUSALS[cause.code]) : undefined) ?? errorText(cause));
    }
  };
  const [choosing, setChoosing] = useState(false);
  const elsewhere = useRef<HTMLButtonElement | null>(null);
  const pick = (words: string): ReactNode => (
    <QuietPick
      label="Runtime"
      search
      value={place}
      items={places}
      disabled={running}
      onChange={(value) => void move(value)}
      align="right"
      trigger={<span className="truncate">{words}</span>}
    />
  );

  const { fields, who, skills } = form;
  const access = accessOf(who.choice, who.people);
  const about = aboutProblems(fields, access);
  const face: Agent = {
    id: "new", name: made?.name ?? (fields.name.trim() || runtime), machineId: session.machineId, harness: session.harness, cwd: "", instructions: "", online: true, busy: false,
    avatar: fields.emoji !== "" ? { emoji: fields.emoji } : null,
  };
  const dropImage = (): void => {
    if (upload !== null) URL.revokeObjectURL(upload.url);
    setUpload(null);
  };

  const create = async (): Promise<void> => {
    if (Object.keys(about).length > 0 || access === null) {
      setTried(true);
      setTab("agent");
      requestAnimationFrame(() => rows.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
      return;
    }
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    making.current = true;
    setBusy(true);
    setError(null);
    await sending.current;
    const answer = await makeAgent(store, w, { ...createInput(fields, access), ...(skills.length > 0 && { skills }), builder: session.id }, upload?.file ?? null);
    if (answer === null || !("agent" in answer)) {
      setBusy(false);
      making.current = false;
      unsaved.current = true;
      void flush();
      if (answer !== null && "nameTaken" in answer) {
        setNameError(answer.nameTaken);
        setTab("agent");
      } else if (answer !== null) {
        setError(answer.refused);
        if (answer.lacking !== undefined) {
          setLacking({ machineId: session.machineId, ids: answer.lacking });
          setTab("agent");
        }
      }
      return;
    }
    gone.current = true;
    await store.refreshAgents();
    if (isForChat(w)) return landInChat(answer.agent.id);
    setMade(answer.agent);
  };

  const discard = async (): Promise<void> => {
    gone.current = true;
    try {
      await sending.current;
      await store.client.builder.remove(w, session.id);
      go(href.newAgent());
    } catch (cause) {
      gone.current = false;
      unsaved.current = true;
      void flush();
      setAsking(false);
      toast("error", errorText(cause));
    }
  };

  if (made !== null) {
    return (
      <>
        <PageHeader title="New agent" back={<IconButton icon={ArrowLeft} label="All agents" onClick={() => go(href.page("team", "agents"))} />} />
        <Page scroll title={`${made.name} is ready`}>
          <StepDone agent={made} face={<AvatarFace agent={face} upload={upload?.url ?? null} size={56} />} words={`Runs on ${runtime} on ${machine?.name ?? "its machine"}`} />
          <Foot>
            <Button kind="primary" wide onClick={() => go(href.agent(made.id))}>Open {made.name}</Button>
          </Foot>
        </Page>
      </>
    );
  }

  const away = machine === undefined || !machine.online;
  return (
    <>
      <PageHeader title={isForChat(w) ? NEED_AGENT.head : "New agent"} back={<IconButton icon={ArrowLeft} label="Back" onClick={() => go(href.newAgent())} />}>
        {!away && pick(`${runtime} · ${machine.name}`)}
      </PageHeader>
      {narrow && (
        <HeadTabs
          under
          label="New agent"
          items={[{ value: "chat", label: "Chat" }, { value: "agent", label: "Agent", dot }]}
          value={tab}
          onChange={(next) => {
            setTab(next);
            if (next === "agent") setDot(false);
          }}
        />
      )}
      <Beside
        shown={tab === "chat" ? "lead" : "side"}
        lead={
          away ? (
            <Page scroll blocks>
              <Empty page act={places.length > 0 ? { icon: Monitor, label: "Choose another machine", ref: elsewhere, haspopup: "menu", expanded: choosing, onPress: () => setChoosing(!choosing) } : { icon: Monitor, label: "Add a machine", onPress: () => go(href.addMachine) }}>{awayWords(machine)}</Empty>
              {choosing && <ActionMenu anchor={elsewhere} label="Runtime" items={places.map((one) => ({ kind: "act", label: one.label, onPick: () => void (!running && move(one.value)) }))} onClose={() => setChoosing(false)} />}
            </Page>
          ) : chat === undefined ? (
            <Page scroll blocks>
              <Skeleton rows={3} />
            </Page>
          ) : (
            <Conversation
              chat={chat}
              agent={{ id: chat.agentId, name: "Agent builder", machineId: session.machineId, harness: session.harness, cwd: "", instructions: "", online: true, busy: false }}
              target={null}
              onJump={() => {}}
              builder={{
                empty: (say) => (
                  <Stack gap="s" align="center">
                    <Text role="title" as="h2">What should it do?</Text>
                    <Stack gap="xs" align="center">
                      {EXAMPLES.map((one) => (
                        <Pill key={one} onClick={() => say(one)}>{one}</Pill>
                      ))}
                    </Stack>
                  </Stack>
                ),
              }}
            />
          )
        }
        side={
          <div ref={rows} onFocus={track} onBlur={() => (focused.current = null)}>
            <Blocks>
              <AgentForm
                draft={{ fields, who, skills, approved: [], upload, keepSource: false }}
                face={face}
                has={upload !== null || fields.emoji !== ""}
                problems={about}
                nameError={nameError}
                tried={tried}
                waiting={offered}
                onFields={(patch) => {
                  if (patch.name !== undefined) setNameError(null);
                  save({ ...latest.current, fields: { ...latest.current.fields, ...patch } });
                }}
                onWho={(next) => save({ ...latest.current, who: next })}
                {...(lacking?.machineId === session.machineId && { lacking: lacking.ids })}
                onSkills={(next) => save({ ...latest.current, skills: next })}
                onEmoji={(emoji) => {
                  dropImage();
                  save({ ...latest.current, bare: false, fields: { ...latest.current.fields, emoji } });
                }}
                onImage={(file) => {
                  dropImage();
                  setUpload({ file, url: imageUrl(file) });
                  save({ ...latest.current, bare: true, fields: { ...latest.current.fields, emoji: "" } });
                }}
                onRemove={() => {
                  dropImage();
                  save({ ...latest.current, bare: true, fields: { ...latest.current.fields, emoji: "" } });
                }}
              />
              {error !== null && <Text role="small" tone="danger" as="p">{error}</Text>}
              <Foot>
                <Button kind="finish" wide busy={busy} disabled={about.name !== undefined || about.who !== undefined} onClick={() => void create()}>Create agent</Button>
              </Foot>
              <DeleteAct label="Discard" onPress={() => (spoken ? setAsking(true) : void discard())} />
            </Blocks>
          </div>
        }
      />
      {asking && (
        <Confirm title="Discard this draft?" confirm="Discard" danger onConfirm={() => void discard()} onClose={() => setAsking(false)}>
          <Text as="p">The conversation and the draft are deleted.</Text>
        </Confirm>
      )}
    </>
  );
}

export function BuilderPage({ id }: { id: string }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [read, setRead] = useState<Read>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    store.client.builder.list(w).then(
      (list) => {
        const found = list.find((one) => one.id === id);
        if (found !== undefined) store.chat.keepOut(found.chatId);
        if (live) setRead(found ?? "gone");
      },
      (cause) => {
        if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
        else if (live) setRead({ failed: errorText(cause) });
      },
    );
    return () => {
      live = false;
    };
  }, [store, w, id, attempt]);

  if (read !== null && typeof read === "object" && "id" in read) return <Builder session={read} onSession={setRead} />;
  return (
    <>
      <PageHeader title={isForChat(w) ? NEED_AGENT.head : "New agent"} back={<IconButton icon={ArrowLeft} label="Back" onClick={() => go(href.newAgent())} />} />
      <Page scroll blocks>
        {read === null ? (
          <Skeleton rows={4} />
        ) : read === "gone" ? (
          <Empty page act={{ icon: ArrowLeft, label: "Go to a new agent", onPress: () => go(href.newAgent()), fill: true }}>This draft is gone</Empty>
        ) : (
          <Empty page act={{ icon: RotateCw, label: "Try again", onPress: () => (setRead(null), setAttempt(attempt + 1)), fill: true }}>{read.failed}</Empty>
        )}
      </Page>
    </>
  );
}

const MOVE_REFUSALS: Record<string, string> = { ...AGENT_REFUSALS, answer_in_progress: "An answer is under way. Change it when it has finished." };

const awayWords = (machine: Machine | undefined): string => (machine === undefined ? "Its machine is gone." : `${machine.name} is offline.`);
