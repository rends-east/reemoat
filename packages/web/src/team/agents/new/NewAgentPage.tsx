import { Check, X } from "lucide-react";
import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import { ApiError, errorText } from "../../../http";
import { Button, Empty, Icon, IconButton, Skeleton, Spinner } from "../../../ui/bits";
import { useApp } from "../../context";
import { MachineDialog } from "../../people/Machines";
import { rightsOf } from "../../roles";
import { go, href, newAgentFrom } from "../../route";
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
  type AccessChoice,
  type Copy,
  type Fields,
} from "../model";
import { StepAbout } from "./StepAbout";
import { StepDone } from "./StepDone";
import { StepWhere } from "./StepWhere";
import { aboutProblems, anotherOf, chosenWords, firstMachine, pickMachine, pickRuntime, stepOf, STEPS, whereProblems, withMachine, type Draft, type Step } from "./steps";

const toTeam = (): void => go(href.section("team"));

type Read = AgentDetail | "gone" | { failed: string } | null;

export function NewAgentPage({ sub }: { sub: string | undefined }): ReactNode {
  const { on, copy } = newAgentFrom(sub);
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

  if (copy === undefined) return <Maker on={on} source={null} />;
  if (read !== null && typeof read === "object" && "id" in read) return <Maker on={on} source={read} />;
  return (
    <Frame title="Duplicate agent">
      {read === null ? (
        <Skeleton rows={4} />
      ) : read === "gone" ? (
        <Empty>There is no such agent here, or you may not copy it.</Empty>
      ) : (
        <Empty failed action={<Button size="sm" onClick={() => setAttempt(attempt + 1)}>Retry</Button>}>{read.failed}</Empty>
      )}
    </Frame>
  );
}

/** The page's frame: a header that closes it, a body that scrolls by itself and a foot that stays. */
function Frame({
  title,
  nav,
  heading,
  scroller,
  headingRef,
  onSubmit,
  summary,
  actions,
  alert,
  children,
}: {
  title: string;
  nav?: ReactNode;
  heading?: string;
  scroller?: RefObject<HTMLDivElement | null>;
  headingRef?: RefObject<HTMLHeadingElement | null>;
  onSubmit?: (event: FormEvent) => void;
  summary?: string;
  actions?: ReactNode;
  alert?: string | null;
  children: ReactNode;
}): ReactNode {
  return (
    <>
      <PageHeader title={<span className="truncate">{title}</span>} back={<IconButton icon={X} label="Close" size="bar" onClick={toTeam} />}>
        {nav}
      </PageHeader>
      <form noValidate onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
        <div ref={scroller} className="relative min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-4 pt-5 sm:px-8">
            {heading !== undefined && (
              <h1 ref={headingRef} tabIndex={-1} className="mb-4 text-xl font-semibold outline-none wrap-anywhere">
                {heading}
              </h1>
            )}
            {children}
          </div>
        </div>
        {alert != null && (
          <p role="alert" className="shrink-0 border-t border-edge bg-surface px-4 py-2 text-sm text-danger">
            {alert}
          </p>
        )}
        {actions !== undefined && (
          <footer className="pb-safe flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-t border-edge bg-surface px-4 pt-3 sm:px-8">
            <p className="order-first min-w-0 basis-full truncate text-xs text-muted sm:order-none sm:basis-0 sm:flex-1 sm:text-sm">{summary}</p>
            <div className="ml-auto flex items-center gap-2">{actions}</div>
          </footer>
        )}
      </form>
    </>
  );
}

function StepsNav({ step, onGo }: { step: Step; onGo: (step: Step) => void }): ReactNode {
  return (
    <>
      <ol aria-label="Steps" className="hidden items-center gap-1 sm:flex">
        {STEPS.map((one, at) => {
          const here = one.n === step;
          const done = one.n < step;
          const mark = (
            <span
              aria-hidden="true"
              className={`flex h-5 w-5 items-center justify-center rounded-full text-2xs font-semibold ${here ? "bg-brand text-on-brand" : done ? "bg-raised text-fg" : "border border-edge-strong text-muted"}`}
            >
              {done ? <Icon as={Check} size={12} /> : one.n}
            </span>
          );
          const look = `inline-flex min-h-8 items-center gap-1.5 rounded-full px-2 text-xs ${here ? "font-semibold text-fg" : done ? "text-fg" : "text-muted"}`;
          return (
            <li key={one.n} className="flex items-center gap-1" {...(here && { "aria-current": "step" as const })}>
              {at > 0 && <span aria-hidden="true" className="h-px w-4 bg-edge-strong" />}
              {done && step !== 3 ? (
                <button type="button" onClick={() => onGo(one.n)} className={`tap press ${look} hover:bg-raised`}>
                  {mark}
                  {one.name}
                </button>
              ) : (
                <span className={look}>
                  {mark}
                  {one.name}
                </span>
              )}
            </li>
          );
        })}
      </ol>
      <span className="pr-2 text-xs font-normal text-muted sm:hidden">
        {stepOf(step).name} · {step} of 3
      </span>
    </>
  );
}

function Maker({ on, source }: { on: string | undefined; source: AgentDetail | null }): ReactNode {
  const { store, state, ui } = useApp();
  const w = state.workspace?.id ?? "";
  const mine = state.machines.filter((one) => one.mine);
  const [copy] = useState<Copy | null>(() => (source === null ? null : copyOf(source, state.agents.map((one) => one.name), mine)));
  const sourceImage = source?.avatar != null && "image" in source.avatar;
  const [copying, setCopying] = useState(source !== null);
  const [step, setStep] = useState<Step>(1);
  const [draft, setDraft] = useState<Draft>(() => ({
    fields: copy?.fields ?? withMachine({ ...EMPTY_FIELDS }, firstMachine(mine, on)),
    who: { choice: "me", people: [] },
    approved: [],
    upload: null,
    keepSource: sourceImage,
  }));
  const [picked, setPicked] = useState(source !== null);
  const [tried, setTried] = useState({ where: false, about: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [made, setMade] = useState<Agent | null>(null);
  const [looked, setLooked] = useState(0);
  const [adding, setAdding] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const held = useRef(draft.upload);
  held.current = draft.upload;
  const extras = useExtras(copying ? source?.id : undefined);

  const { fields, who, approved, upload } = draft;
  const machine = mine.find((one) => one.id === fields.machineId);
  const access = accessOf(who.choice, who.people);
  const where = whereProblems(fields, machine);
  const about = aboutProblems(fields, access);
  const patch = (next: Partial<Draft>): void => setDraft((was) => ({ ...was, ...next }));
  const change = (next: Partial<Fields>): void => {
    if (next.name !== undefined) setNameError(null);
    setError(null);
    setDraft((was) => ({ ...was, fields: { ...was.fields, ...next } }));
  };

  // A machine that links or goes after the page opened: the choice follows what is there.
  useEffect(() => {
    setDraft((was) => {
      const own = mine.find((one) => one.id === was.fields.machineId);
      if (own === undefined) return mine.length === 0 ? was : { ...was, fields: withMachine({ ...was.fields, machineId: "", harness: "" }, firstMachine(mine, on)) };
      return own.harnesses.some((one) => one.id === was.fields.harness) || own.harnesses.length === 0 ? was : { ...was, fields: withMachine({ ...was.fields, harness: "" }, own) };
    });
  }, [state.machines]);

  useEffect(() => () => {
    if (held.current !== null) URL.revokeObjectURL(held.current.url);
  }, []);

  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
    const landing = step === 2 ? scroller.current?.querySelector<HTMLElement>("[data-first]") : heading.current;
    landing?.focus({ preventScroll: true });
  }, [step, mine.length === 0]);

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
    let agent: Agent;
    try {
      agent = await store.client.createAgent(w, createInput(fields, access, copying ? copy?.args : undefined));
    } catch (cause) {
      setBusy(false);
      if (ApiError.isApiError(cause) && cause.status === 401) return store.signedOut();
      const words = (ApiError.isApiError(cause) ? AGENT_REFUSALS[cause.code] : undefined) ?? errorText(cause);
      if (ApiError.isApiError(cause) && cause.code === "name_taken") {
        setNameError(words);
        setLooked((n) => n + 1);
      } else setError(words);
      return;
    }
    if (upload !== null) await store.act((to) => store.client.agent.putAvatar(to, agent.id, upload.file));
    else if (copying && source !== null && draft.keepSource && sourceImage && fields.emoji === "") {
      await store.act(async (to) => store.client.agent.putAvatar(to, agent.id, await store.client.agent.avatar(to, source.id)));
    }
    if (copying) for (const one of extras) if (!one.asks || approved.includes(one.key)) await store.act((to) => one.give(to, agent.id));
    await store.refreshAgents();
    setMade(agent);
    setStep(3);
    setBusy(false);
  };

  const submit = (event: FormEvent): void => {
    // A dialog opened from inside is a portal, and its submit bubbles here through React.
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
    const next = mine.find((one) => one.id === id);
    if (next === undefined) return;
    setPicked(true);
    setDraft((was) => ({ ...was, fields: pickMachine(was.fields, next, picked) }));
  };

  const another = (): void => {
    drop();
    setDraft({ fields: anotherOf(fields), who: { choice: "me", people: [] }, approved: [], upload: null, keepSource: false });
    setCopying(false);
    setTried({ where: false, about: false });
    setError(null);
    setNameError(null);
    setMade(null);
    setStep(1);
  };

  const title = copying && source !== null ? `Duplicate ${source.name}` : "New agent";

  if (mine.length === 0) {
    return (
      <Frame title={title}>
        <Empty action={<Button size="sm" onClick={() => setAdding(true)}>Add a machine</Button>}>An agent runs on one of your machines, and none is connected yet.</Empty>
        {adding && <MachineDialog onClose={() => setAdding(false)} />}
      </Frame>
    );
  }

  const rights = rightsOf(state.workspace?.role);
  const runtime = machine?.harnesses.find((one) => one.id === fields.harness)?.name ?? "";
  const chosen = chosenWords(fields, mine);

  return (
    <Frame
      title={title}
      nav={<StepsNav step={step} onGo={setStep} />}
      heading={step === 1 ? "Where should it run?" : step === 2 ? "Who is it?" : `${made?.name ?? "The agent"} is ready`}
      scroller={scroller}
      headingRef={heading}
      onSubmit={submit}
      summary={chosen}
      alert={step === 2 ? error : null}
      actions={
        <Fragment key={step}>
          {step === 1 ? (
            <Button size="sm" type="submit" tone="primary">
              Next
            </Button>
          ) : step === 2 ? (
            <>
              <Button size="sm" onClick={() => setStep(1)}>Back</Button>
              <Button size="sm" type="submit" tone="primary" disabled={busy}>
                {busy && <Spinner />}
                Create agent
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" onClick={another}>Make another</Button>
              <Button size="sm" type="submit" tone="primary" className="max-w-56">
                <span className="truncate">Open {made?.name}</span>
              </Button>
            </>
          )}
        </Fragment>
      }
    >
      {step === 1 && (
        <StepWhere
          fields={fields}
          mine={mine}
          problems={tried.where ? where : {}}
          onMachine={(next) => {
            if (next.id !== fields.machineId) setPicked(true);
            setDraft((was) => ({ ...was, fields: pickMachine(was.fields, next, picked) }));
          }}
          onRuntime={(harness) => setDraft((was) => ({ ...was, fields: pickRuntime(was.fields, harness) }))}
          onFolder={(cwd) => change({ cwd })}
          onAdded={pickById}
          onMode={(mode) => change({ mode })}
        />
      )}
      {step === 2 && (
        <StepAbout
          draft={draft}
          face={face}
          has={upload !== null || fields.emoji !== "" || (draft.keepSource && sourceImage)}
          problems={about}
          nameError={nameError}
          tried={tried.about}
          extras={copying ? extras : []}
          source={copying && source !== null && copy !== null ? { name: source.name, argsLeft: copy.argsLeft } : null}
          onFields={change}
          onWho={(next: { choice: AccessChoice; people: string[] }) => patch({ who: next })}
          onApproved={(next) => patch({ approved: next })}
          onEmoji={(emoji) => {
            drop();
            setDraft((was) => ({ ...was, upload: null, keepSource: false, fields: { ...was.fields, emoji } }));
          }}
          onImage={(file) => {
            drop();
            setDraft((was) => ({ ...was, upload: { file, url: imageUrl(file) }, keepSource: false, fields: { ...was.fields, emoji: "" } }));
          }}
          onRemove={() => {
            drop();
            setDraft((was) => ({ ...was, upload: null, keepSource: false, fields: { ...was.fields, emoji: "" } }));
          }}
        />
      )}
      {step === 3 && made !== null && (
        <StepDone
          face={<AvatarFace agent={face} upload={upload?.url ?? null} size={56} />}
          words={`Runs on ${runtime} on ${machine?.name ?? "its machine"}`}
          offline={machine?.online === false}
          onTask={rights.write ? () => ui.newTask({ agentId: made.id }) : null}
          onChat={rights.chat ? () => void store.chat.create(made.id).then((chat) => chat !== null && go(href.chat(chat))) : null}
          onSkills={() => go(`${href.agent(made.id)}/skills`)}
        />
      )}
    </Frame>
  );
}
