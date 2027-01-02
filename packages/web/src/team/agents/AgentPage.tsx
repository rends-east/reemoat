import { Empty, HeadOff } from "@reemoat/ui";
import { ChevronLeft, ArrowLeft, RotateCw } from "lucide-react";
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { IconButton, Skeleton } from "../../ui/bits";
import { useApp } from "../context";
import { useMedia, useStored } from "../hooks";
import { PageBody } from "../parts";
import { go, href, useRoute } from "../route";
import { PageHeader, useShell } from "../shell/PageHeader";
import type { Agent, AgentDetail } from "../types";
import { AccessTab } from "./AccessTab";
import { ArgsTab } from "./ArgsTab";
import { EnvTab } from "./EnvTab";
import { filledAgent, type Fields } from "./model";
import { MessengerList } from "../messengers/MessengersSection";
import { doneMoving, hearMoving, movingNow } from "./overview/acts";
import { Crumbs, HeaderActions } from "./overview/Header";
import { faceOf, SECTIONS, type Section } from "./overview/model";
import { Overview } from "./overview/Overview";
import { Sections } from "./overview/Sections";
import { RunsTab } from "./RunsTab";
import { InstructionsTab, SettingsTab } from "./SettingsTab";
import { SkillsTab } from "./SkillsTab";
import { ToolsTab } from "./ToolsTab";
import { waitingTab } from "./waiting";

type Read = AgentDetail | "brief" | "gone" | { failed: string } | null;

export function AgentPage({ id }: { id: string }): ReactNode {
  const { store, state } = useApp();
  const phone = useShell().phone;
  const w = state.workspace?.id ?? "";
  const guest = state.workspace?.role === "guest";
  const tick = state.agentTicks.get(id) ?? 0;
  const listed = state.agents.find((one) => one.id === id);
  const [read, setRead] = useState<Read>(null);
  const [attempt, setAttempt] = useState(0);
  const sub = useRoute().sub;
  const face = faceOf(sub);
  const section: Section | null = face === "waiting" ? "skills" : face;
  const [edits, setEdits] = useState<Partial<Fields>>({});
  const [visited, setVisited] = useState<ReadonlySet<Section>>(new Set());
  const [hidden, setHidden] = useStored("reemoat.team.propsHidden", "0");
  const wide = useMedia("(min-width: 1024px)");

  useEffect(() => {
    if (section !== null && !visited.has(section)) setVisited(new Set([...visited, section]));
  }, [section, visited]);
  useEffect(() => {
    if (guest || face !== "waiting") return;
    Promise.all([store.client.skills.links(w, id), store.client.tools.links(w, id)]).then(
      ([skills, tools]) => {
        history.replaceState(null, "", href.agentSection(id, waitingTab(skills, tools)));
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      },
      () => {},
    );
  }, [store, w, id, guest, face]);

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
  const inside = detail !== null && section !== null;
  const wantsMove = useSyncExternalStore(hearMoving, movingNow) === id;
  useEffect(() => {
    if (!wantsMove || !inside || section !== "settings") return;
    const where = document.querySelector<HTMLElement>("[data-where]");
    const field = where?.querySelector("button");
    if (where === null || where === undefined || field === null || field === undefined) return;
    where.scrollIntoView({ block: "center" });
    field.focus();
    doneMoving();
  });
  const docked = wide && hidden !== "1";
  const back = <IconButton icon={ChevronLeft} label={inside ? "Back to the overview" : "Back to agents"} size={phone ? "bar" : "nav"} onClick={() => go(inside ? href.agent(id) : href.page("team", "agents"))} />;

  return (
    <>
      <PageHeader
        back={back}
        title={<Crumbs name={agent === null || !inside ? null : agent.name} {...(inside ? { to: href.agent(id) } : {})} />}
      >
        {agent !== null && !inside && <HeaderActions agent={agent} detail={detail} docked={docked} wide={wide} onPanel={() => setHidden(hidden === "1" ? "0" : "1")} onSaved={saved} />}
      </PageHeader>
      {guest || read === "gone" || (read === "brief" && listed === undefined) ? (
        <PageBody><Empty page act={{ icon: ArrowLeft, label: "Go to agents", onPress: () => go(href.page("team", "agents")), fill: true }}>There is no such agent here, or you may not see it</Empty></PageBody>
      ) : read !== null && typeof read === "object" && "failed" in read ? (
        <PageBody><Empty page act={{ icon: RotateCw, label: "Try again", onPress: () => setAttempt(attempt + 1), fill: true }}>{read.failed}</Empty></PageBody>
      ) : agent === null ? (
        <PageBody><Skeleton rows={4} /></PageBody>
      ) : inside ? (
        <Sections id={id} face={section}>
          {SECTIONS.filter((one) => one === section || visited.has(one)).map((one) => (
            <HeadOff key={one} off={one !== section}>
            <div hidden={one !== section}>
              {one === "settings" && <SettingsTab agent={detail} edits={edits} setEdits={setEdits} onSaved={saved} />}
              {one === "instructions" && <InstructionsTab agent={detail} edits={edits} setEdits={setEdits} onSaved={saved} />}
              {one === "skills" && <SkillsTab agent={detail} />}
              {one === "tools" && <ToolsTab agent={detail} />}
              {one === "environment" && <EnvTab agent={detail} active={one === section} />}
              {one === "arguments" && <ArgsTab agent={detail} onSaved={saved} />}
              {one === "access" && <AccessTab agent={detail} onSaved={saved} />}
              {one === "messengers" && <MessengerList agent={detail} />}
              {one === "runs" && <RunsTab agent={detail} />}
            </div>
            </HeadOff>
          ))}
        </Sections>
      ) : (
        <Overview agent={agent} detail={detail} docked={docked} />
      )}
    </>
  );
}
