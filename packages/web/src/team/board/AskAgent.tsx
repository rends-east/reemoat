import { useOrderedProjects } from "../projects/FolderTree";
import { projectItems } from "../projects/picks";
import { offered } from "../projects/words";
import { useState, type ReactNode } from "react";
import { Folder } from "lucide-react";
import { Button as KitButton, Inline } from "@reemoat/ui";
import { Icon } from "../../ui/bits";
import { QuietPick } from "../../ui/kit/QuietPick";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { agentItems, AssigneeLabel } from "./Assign";
import { Line, SHORTCUT } from "./Chips";
import { Sheet } from "./Sheet";

/** A few words handed to an agent, which files the task itself. */
export function AskAgent({ tabs, preset, onClose }: { tabs: ReactNode; preset: { agentId?: string; projectId?: string; ask?: string; title?: string }; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const [text, setText] = useState(preset.ask ?? preset.title ?? "");
  const [agentId, setAgentId] = useState(preset.agentId ?? "");
  const [projectId, setProjectId] = useState(preset.projectId ?? "");
  const [busy, setBusy] = useState(false);
  const agents = state.agents.filter((one) => one.archived !== true);
  const agent = agents.find((one) => one.id === agentId);
  const ordered = useOrderedProjects();
  const projects = offered(ordered, projectId || null).filter((one) => !one.archived);
  const project = projects.find((one) => one.id === projectId);
  const held = busy || agent === undefined || text.trim() === "";

  const ask = async (): Promise<void> => {
    if (held) return;
    setBusy(true);
    const done = await store.act((w) => store.client.quickTask(w, { text: text.trim(), agentId: agent.id, ...(project !== undefined && { projectId: project.id }) }));
    setBusy(false);
    if (!done) return;
    toast("ok", `${agent.name} was asked to file it. The inbox says how it went.`);
    onClose();
  };

  return (
    <Sheet
      title="New task"
      tabs={tabs}
      onClose={onClose}
      who={
        <Line name="Ask">
          <QuietPick
            label="Agent"
            value={agentId}
            search
            items={agentItems(agents, false).slice(1)}
            onChange={setAgentId}
            trigger={agent === undefined ? <span className="text-muted">Choose an agent</span> : <AssigneeLabel agent={agent} />}
          />
        </Line>
      }
      text={{ value: text, onChange: setText, label: "What the task is about", placeholder: "Say it in your own words. The agent writes the task.", autoFocus: true }}
      chips={
        <QuietPick
          look="chip"
          label="Project"
          value={project?.id ?? ""}
          items={[{ value: "", label: "No project" }, ...projectItems(projects)]}
          onChange={setProjectId}
          trigger={
            <>
              <Icon as={Folder} size={14} className="shrink-0 text-faint" />
              <span className="truncate">{project?.name ?? "Project"}</span>
            </>
          }
        />
      }
      foot={
        <KitButton wide kind="finish" type="submit" disabled={held} busy={busy}>
          <Inline gap="xs">
            <span>Ask</span>
            <span aria-hidden className="text-2xs [@media(pointer:coarse)]:hidden">{SHORTCUT}</span>
          </Inline>
        </KitButton>
      }
      onSubmit={() => void ask()}
    />
  );
}
