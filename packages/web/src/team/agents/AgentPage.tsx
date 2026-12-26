import { Archive, ChevronLeft, Copy as CopyGlyph, MessageSquare, MoveRight } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button, DangerButton, Dropdown, Empty, Icon, IconButton, Skeleton, tabPill, TwoStep } from "../../ui/bits";
import { NewAgent } from "../board/NewAgent";
import { useApp } from "../context";
import { useNow } from "../hooks";
import { PageBody } from "../parts";
import { rightsOf } from "../roles";
import { go, href, useRoute } from "../route";
import { PageHeader } from "../shell/PageHeader";
import type { Agent, AgentDetail } from "../types";
import { AccessTab } from "./AccessTab";
import { ArgsTab } from "./ArgsTab";
import { AgentAvatar } from "./Avatar";
import { EnvTab } from "./EnvTab";
import { copyOf, filledAgent, mayOf, presence, readyWords, type Copy, type Fields } from "./model";
import { Restore } from "./Restore";
import { RunsTab } from "./RunsTab";
import { InstructionsTab, SettingsTab } from "./SettingsTab";
import { SkillsTab } from "./SkillsTab";
import { ToolsTab } from "./ToolsTab";
import { waitingTab } from "./waiting";
import { MessengerList } from "../messengers/MessengersSection";
import { closed } from "../ties";

const TABS = ["settings", "instructions", "skills", "tools", "environment", "arguments", "access", "messengers", "runs"] as const;
type Tab = (typeof TABS)[number];
const TAB_NAME: Record<Tab, string> = { settings: "Settings", instructions: "Instructions", skills: "Skills", tools: "Tools", environment: "Environment", arguments: "Arguments", access: "Access", messengers: "Messengers", runs: "Runs" };

type Read = AgentDetail | "brief" | "gone" | { failed: string } | null;

export function AgentPage({ id }: { id: string }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const guest = state.workspace?.role === "guest";
  const tick = state.agentTicks.get(id) ?? 0;
  const listed = state.agents.find((one) => one.id === id);
  const [read, setRead] = useState<Read>(null);
  const [attempt, setAttempt] = useState(0);
  const sub = useRoute().sub;
  const [tab, setTab] = useState<Tab>(TABS.find((one) => one === sub) ?? (sub === "waiting" ? "skills" : "settings"));
  useEffect(() => {
    if (guest || sub !== "waiting") return;
    Promise.all([store.client.skills.links(w, id), store.client.tools.links(w, id)]).then(
      ([skills, tools]) => setTab(waitingTab(skills, tools)),
      // The tab of skills says what went wrong.
      () => {},
    );
  }, [store, w, id, guest, sub]);
  const [edits, setEdits] = useState<Partial<Fields>>({});

  useEffect(() => {
    if (guest) return;
    let live = true;
    store.client.agent.get(w, id).then(
      (agent) => live && setRead(agent),
      (cause) => {
        if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
        else if (!live) return;
        else if (ApiError.isApiError(cause) && cause.status === 403) setRead("brief");
        else if (ApiError.isApiError(cause) && cause.status === 404) setRead("gone");
        else setRead((held) => (held !== null && typeof held === "object" && "id" in held ? held : { failed: errorText(cause) }));
      },
    );
    return () => {
      live = false;
    };
  }, [store, w, id, guest, tick, attempt, listed?.updatedAt, listed?.online]);

  const saved = useCallback(
    (agent: AgentDetail): void => {
      setRead(agent);
      store.agentSaid(agent);
    },
    [store],
  );

  const detail = read !== null && typeof read === "object" && "id" in read ? read : null;
  const agent: Agent | null = detail !== null ? filledAgent(detail) : read === "brief" && listed !== undefined ? listed : null;
  const back = <IconButton icon={ChevronLeft} label="Back to the team" size="nav" onClick={() => go(href.section("team"))} />;

  return (
    <>
      <PageHeader title={<span className="truncate">{agent?.name ?? "Agent"}</span>} back={back} />
      <PageBody>
        {guest || read === "gone" || (read === "brief" && listed === undefined) ? (
          <Empty>There is no such agent here, or you may not see it.</Empty>
        ) : read !== null && typeof read === "object" && "failed" in read ? (
          <Empty failed action={<Button onClick={() => setAttempt(attempt + 1)}>Retry</Button>}>{read.failed}</Empty>
        ) : agent === null ? (
          <Skeleton rows={4} />
        ) : (
          <>
            <Head agent={agent} detail={detail} onSettings={() => setTab("settings")} onSaved={saved} />
            {detail === null ? (
              <p className="mt-4 text-sm text-muted">Its owner has not let you start it, so how it is set up is not shown.</p>
            ) : (
              <>
                <div role="tablist" aria-label="About the agent" className="mt-4 mb-4 flex flex-wrap gap-1">
                  {TABS.map((one) => (
                    <button key={one} type="button" role="tab" aria-selected={tab === one} onClick={() => setTab(one)} className={tabPill(tab === one)}>
                      {TAB_NAME[one]}
                    </button>
                  ))}
                </div>
                <div role="tabpanel" aria-label={TAB_NAME[tab]}>
                  {tab === "settings" && <SettingsTab agent={detail} edits={edits} setEdits={setEdits} onSaved={saved} />}
                  {tab === "instructions" && <InstructionsTab agent={detail} edits={edits} setEdits={setEdits} onSaved={saved} />}
                  {tab === "skills" && <SkillsTab agent={detail} />}
                  {tab === "tools" && <ToolsTab agent={detail} />}
                  {tab === "environment" && <EnvTab agent={detail} />}
                  {tab === "arguments" && <ArgsTab agent={detail} onSaved={saved} />}
                  {tab === "access" && <AccessTab agent={detail} onSaved={saved} />}
                  {tab === "messengers" && <MessengerList agent={detail} />}
                  {tab === "runs" && <RunsTab agent={detail} />}
                </div>
              </>
            )}
          </>
        )}
      </PageBody>
    </>
  );
}

function Head({ agent, detail, onSettings, onSaved }: { agent: Agent; detail: AgentDetail | null; onSettings: () => void; onSaved: (agent: AgentDetail) => void }): ReactNode {
  const { store, state, ui } = useApp();
  const [armed, setArmed] = useState(false);
  const [copy, setCopy] = useState<Copy | null>(null);
  const now = useNow(false);
  const may = mayOf(agent);
  const rights = rightsOf(state.workspace?.role);
  const here = presence(agent, now);
  const why = readyWords(agent.ready);
  const archived = agent.archived === true;
  const mine = state.machines.filter((one) => one.mine);
  const open = state.tasks.filter((task) => !closed(task));

  const chat = async (): Promise<void> => {
    const made = await store.chat.create(agent.id);
    if (made !== null) go(href.chat(made));
  };
  // Moving is the machine picker of the settings, which the button brings into view.
  const move = (): void => {
    onSettings();
    window.setTimeout(() => {
      const where = document.querySelector<HTMLElement>("[data-where]");
      where?.scrollIntoView({ block: "center" });
      where?.querySelector("button")?.focus();
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-w-0 items-start gap-3">
        <AgentAvatar agent={agent} size={48} dim={archived || !agent.online} />
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold wrap-anywhere">{agent.name}</h1>
          <p className="text-xs text-muted">{[here.word, here.load, agent.owner !== undefined && `owned by ${agent.owner.name || "somebody"}`].filter(Boolean).join(" · ")}</p>
          {agent.description !== undefined && agent.description !== "" && <p className="mt-1 text-sm wrap-anywhere">{agent.description}</p>}
          {why !== null && <p role="status" className={`mt-1 text-xs ${agent.ready?.state === "no" ? "text-danger" : "text-muted"}`}>{why}</p>}
          {!may.start && !archived && <p className="mt-1 text-xs text-muted">You may not start it: its owner decides who may.</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {may.start && !archived && rights.chat && (
          <Button size="sm" onClick={() => void chat()}>
            <Icon as={MessageSquare} size={13} />
            Chat
          </Button>
        )}
        {may.start && !archived && rights.write && (
          <Dropdown
            variant="chip"
            label={`Assign a task to ${agent.name}`}
            items={[{ value: "", label: "New task…" }, ...open.map((task) => ({ value: task.id, label: `${task.key} ${task.title}` }))]}
            value={null}
            onChange={(value) => {
              const task = open.find((one) => one.id === value);
              if (task === undefined) ui.newTask({ agentId: agent.id });
              else ui.change(task, { agentId: agent.id });
            }}
            trigger={<span className="text-xs font-medium">Assign</span>}
          />
        )}
        {detail !== null && rights.write && (
          <Button size="sm" onClick={() => setCopy(copyOf(detail, state.agents.map((one) => one.name), mine))}>
            <Icon as={CopyGlyph} size={13} />
            Duplicate
          </Button>
        )}
        {may.secrets && !archived && detail !== null && (
          <Button size="sm" onClick={move}>
            <Icon as={MoveRight} size={13} />
            Move
          </Button>
        )}
        {may.edit && !archived && (
          <TwoStep
            armed={armed}
            onArm={setArmed}
            question="Archive it? Its unfinished runs are cancelled."
            act={{ label: "Archive", danger: true, icon: Archive }}
            onAct={() => store.act(async (w) => onSaved(await store.client.agent.archive(w, agent.id)))}
            rest={
              <DangerButton icon={Archive} size="sm" onClick={() => setArmed(true)}>
                Archive
              </DangerButton>
            }
          />
        )}
        {may.edit && archived && <Restore agent={agent} onDone={() => {}} />}
      </div>
      {copy !== null && (
        <NewAgent
          from={copy}
          source={agent.id}
          {...(agent.avatar != null && "image" in agent.avatar && { image: () => store.client.agent.avatar(state.workspace?.id ?? "", agent.id) })}
          onMade={(made) => go(href.agent(made.id))}
          onClose={() => setCopy(null)}
        />
      )}
    </div>
  );
}
