import { ChevronRight } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button, Blocks, Card, Dot, Icon, Link, More, Grow, Inline, List, ListRow, Page, Section, Split, Stack, Text } from "@reemoat/ui";
import { Skeleton } from "../../../ui/bits";
import { useApp } from "../../context";
import { useNow } from "../../hooks";
import { ago, duration } from "../../parts";
import { href } from "../../route";
import { waitsAcceptance } from "../../skills/model";
import { CAUSE_WORD, RUN_WORD } from "../../task/RunBlock";
import type { Agent, AgentDetail } from "../../types";
import { AgentAvatar } from "../Avatar";
import { Restore } from "../Restore";
import { keeperOf, mayOf, mayWrite, readyWords } from "../model";
import { AgentProps } from "./AgentProps";
import { firstLines, nowOf, weekOf, type Section as SectionName } from "./model";
import { useRuns } from "./useRuns";
import { droppedWords, heldWords, closedWords } from "../../reasons";
import { moveToAnotherMachine } from "./acts";
import { wentAlong } from "../model";
import { machineName, TroubleLine, useTrouble } from "../../task/trouble";

const RECENT = 5;

function Go({ id, to, children }: { id: string; to: SectionName; children: ReactNode }): ReactNode {
  return <More href={href.agentSection(id, to)}>{children}</More>;
}

function Waiting({ agent }: { agent: AgentDetail }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [count, setCount] = useState(0);
  const mine = agent.owner?.id === state.me?.id;
  useEffect(() => {
    if (!mine || agent.archived === true) return;
    let live = true;
    Promise.all([store.client.skills.links(w, agent.id), store.client.tools.links(w, agent.id)]).then(
      ([skills, tools]) => live && setCount(skills.filter(waitsAcceptance).length + tools.filter(waitsAcceptance).length),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [store, w, agent.id, agent.archived, mine, state.skillTick, state.extensionTick, state.agentTicks.get(agent.id)]);
  if (count === 0) return null;
  return (
    <div role="status">
      <a href={href.agentWaiting(agent.id)} className="tap block w-full text-left">
        <Card>
          <Inline gap="s">
            <Grow><Text>{count === 1 ? "One thing waits for you." : `${count} things wait for you.`}</Text></Grow>
            <Dot />
            <Text tone="faint"><Icon as={ChevronRight} size={16} /></Text>
          </Inline>
        </Card>
      </a>
    </div>
  );
}

function SkillNames({ agent }: { agent: AgentDetail }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [names, setNames] = useState<string[] | null>(null);
  useEffect(() => {
    let live = true;
    store.client.skills.links(w, agent.id).then(
      (links) => live && setNames(links.filter((one) => one.enabled).map((one) => one.name)),
      () => live && setNames([]),
    );
    return () => {
      live = false;
    };
  }, [store, w, agent.id, state.skillTick, state.extensionTick]);
  if (names === null) return <Skeleton rows={1} />;
  return <List><ListRow title={names.length === 0 ? <Text tone="muted">None given.</Text> : <Text wrap>{names.join(" · ")}</Text>} /></List>;
}

export function Overview({ agent, detail, docked }: { agent: Agent; detail: AgentDetail | null; docked: boolean }): ReactNode {
  const { state } = useApp();
  const now = useNow(false);
  const may = mayOf(agent);
  const archived = agent.archived === true;
  const runs = useRuns(agent.id, detail !== null);
  const here = nowOf(agent.id, state.tasks);
  const why = readyWords(agent.ready);
  const closed = !archived && (agent.whyNot === "machine_closed" || agent.ready?.reason === "machine_access_denied");
  const week = runs !== null && runs !== "failed" ? weekOf(runs.runs, runs.more, now) : null;
  const text = detail === null ? null : firstLines(detail.instructions, 4);
  const troubled = useTrouble();
  const current = state.agents.find((one) => one.id === agent.id) ?? agent;
  const holding = current.held == null ? null : { kind: "held" as const, words: heldWords(current.held, machineName(state.machines, current.machineId), now), then: null };
  const panel = <AgentProps agent={agent} detail={detail} week={week} />;
  return (
    <Split docked={docked} side={panel}>
      <Page width="text">
        <Blocks>
        <div data-head="">
          <Inline gap="s" align="start">
            <AgentAvatar agent={agent} size={48} dim={archived || !agent.online} />
            <Grow>
              <Stack gap="2xs">
                <Text role="display" as="h1" wrap>{agent.name}</Text>
                {agent.description !== undefined && agent.description !== "" && <Text as="p" wrap>{agent.description}</Text>}
                {holding !== null && !archived && <TroubleLine trouble={holding} agent={current} />}
                {why !== null && !closed && <span role="status"><Text role="small" tone={agent.ready?.state === "no" ? "danger" : "muted"}>{why}</Text></span>}
                {closed && <span role="status"><Text role="small" tone="danger">{closedWords(keeperOf(agent, state))}.</Text></span>}
                {!may.start && !closed && !archived && <Text role="small" tone="muted" as="p">{current.whyNot === "machine_removed" ? "Its machine was removed." : "You may not start it: its owner decides who may."}</Text>}
              </Stack>
            </Grow>
          </Inline>
        </div>
        {closed && may.secrets && (
          <div>
            <Button size="sm" kind="quiet" flush="start" onClick={() => moveToAnotherMachine(agent.id)}>Change machine</Button>
          </div>
        )}
        {archived && may.edit && <Restore agent={agent} onDone={() => {}} />}
        {detail !== null && <Waiting agent={detail} />}
        <Section title="Now">
          {here.doing.length === 0 && here.waiting === 0 ? (
            <List><ListRow title={<Text tone="muted">{agent.load === "working" ? "It is working." : agent.load === "queued" ? "Work is queued." : "Nothing right now."}</Text>} /></List>
          ) : (
            <List>
              {here.doing.map(({ task, since }) => (
                <ListRow key={task.id} mark={<Dot tone="live" />} title={<Link href={href.task(task.id)}>{task.title}</Link>} aside={`started ${ago(since)}`} />
              ))}
              {here.waiting > 0 && <ListRow title={<Text tone="muted">{here.waiting} waiting to start</Text>} />}
            </List>
          )}
        </Section>
        {detail === null ? (
          <Text tone="muted" as="p">Its owner has not let you start it, so how it is set up is not shown.</Text>
        ) : (
          <>
            <Section title="Recent work" action={<Go id={agent.id} to="runs">All runs</Go>}>
              {runs === null ? (
                <Skeleton rows={2} />
              ) : runs === "failed" ? (
                <List><ListRow title={<Text tone="muted">The runs did not load.</Text>} /></List>
              ) : runs.runs.length === 0 ? (
                <List><ListRow title={<Text tone="muted">It has not run yet.</Text>} /></List>
              ) : (
                <List>
                  {runs.runs.slice(0, RECENT).map((run) => {
                    const went = wentAlong(run, runs.runs, machineName(state.machines, run.machineId));
                    return (
                    <ListRow
                      key={run.id}
                      title={
                        run.about === null ? (
                          <Text tone="faint">something you do not see</Text>
                        ) : (
                          <Link href={run.about.type === "task" ? href.task(run.about.id) : run.about.type === "chat" ? href.chat(run.about.id) : href.doc(run.about.id)}>{run.about.title || "Untitled"}</Link>
                        )
                      }
                      aside={
                        <>
                          <Text role="small" tone={run.status === "failed" && went === null ? "danger" : "muted"}>
                          {went ?? troubled(run)?.words ?? (run.status === "cancelled" && droppedWords(run.error?.code, agent.name) !== null ? "Dropped" : RUN_WORD[run.status])}
                          {run.startedAt !== null && run.finishedAt !== null && ` · ${duration(run.finishedAt - run.startedAt)}`}
                          {` · ${ago(run.finishedAt ?? run.queuedAt)}`}
                          {run.cause !== null && run.cause !== "retry" && run.status === "queued" && ` · ${CAUSE_WORD[run.cause] ?? run.cause.replaceAll("_", " ")}`}
                        </Text>
                        </>
                      }
                    />
                    );
                  })}
                </List>
              )}
            </Section>
            <Section title="Instructions" action={<Go id={agent.id} to="instructions">{mayWrite(may) && !archived ? "Edit" : "View"}</Go>}>
              {text !== null && text.lines.length > 0 ? (
                <List><ListRow title={<Text tone="muted" wrap><span className="whitespace-pre-line">{text.lines.join("\n")}{text.more ? "\n…" : ""}</span></Text>} /></List>
              ) : (
                <List><ListRow title={<Text tone="muted">None written.</Text>} /></List>
              )}
            </Section>
            <Section title="Skills" action={<Go id={agent.id} to="skills">{may.edit && !archived ? "Manage" : "All"}</Go>}>
              <SkillNames agent={detail} />
            </Section>
          </>
        )}
        </Blocks>
      </Page>
    </Split>
  );
}
