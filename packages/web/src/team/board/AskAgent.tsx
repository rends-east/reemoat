import { useOrderedProjects } from "../projects/FolderTree";
import { projectItems } from "../projects/picks";
import { offered } from "../projects/words";
import { useState, type ComponentProps } from "react";
import { Folder } from "lucide-react";
import { Button as KitButton } from "@reemoat/ui";
import { Icon } from "../../ui/bits";
import { QuietPick } from "../../ui/kit/QuietPick";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { agentItems, AssigneeLabel } from "./Assign";
import { Line } from "./Chips";
import type { Sheet } from "./Sheet";

export function useAskAgent(preset: { agentId?: string; projectId?: string; ask?: string; title?: string }, onClose: () => void): Pick<ComponentProps<typeof Sheet>, "who" | "text" | "chips" | "foot" | "onSubmit"> {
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

  return {
    who: (
      <Line name="Agent">
        <QuietPick
          look="plain"
          label="Agent"
          value={agentId}
          search
          items={agentItems(agents, false, true, state).slice(1)}
          onChange={setAgentId}
          trigger={agent === undefined ? <span>Choose</span> : <AssigneeLabel agent={agent} />}
        />
      </Line>
    ),
    text: { value: text, onChange: setText, label: "What the task is about", placeholder: "Say it in your own words. The agent writes the task.", autoFocus: true },
    chips: (
      <QuietPick
        look="chip"
        label="Project"
        value={project?.id ?? ""}
        items={[{ value: "", label: "No project" }, ...projectItems(projects)]}
        onChange={setProjectId}
        trigger={
          <>
            <Icon as={Folder} size={12} className="shrink-0 text-faint" />
            <span className="truncate">{project?.name ?? "Project"}</span>
          </>
        }
      />
    ),
    foot: (
      <KitButton wide kind="finish" shortcut="send" type="submit" disabled={held} busy={busy}>
        Ask
      </KitButton>
    ),
    onSubmit: () => void ask(),
  };
}
