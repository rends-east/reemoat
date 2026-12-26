import { useState, type ReactNode } from "react";
import { Button, Dropdown, FIELD } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { Modal } from "../parts";
import { agentItems, AssigneeLabel } from "./Assign";

/** A few words handed to an agent, which files the task itself. */
export function AskAgent({ tabs, preset, onClose }: { tabs: ReactNode; preset: { agentId?: string; projectId?: string; ask?: string; title?: string }; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const [text, setText] = useState(preset.ask ?? preset.title ?? "");
  const [agentId, setAgentId] = useState(preset.agentId ?? "");
  const [projectId, setProjectId] = useState(preset.projectId ?? "");
  const [busy, setBusy] = useState(false);
  const agents = state.agents.filter((one) => one.archived !== true);
  const agent = agents.find((one) => one.id === agentId);
  const projects = state.projects.filter((one) => !one.archived);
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
    <Modal title="New task" onClose={onClose} footer={<Button tone="primary" disabled={held} onClick={() => void ask()}>Ask</Button>}>
      {tabs}
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void ask();
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void ask();
        }}
      >
        <textarea
          {...VERBATIM_FIELD}
          autoFocus
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-label="What the task is about"
          placeholder="Say it in your own words. The agent writes the task."
          className={`${FIELD} h-32 w-full resize-none py-2`}
        />
        <div className="grid gap-2 sm:grid-cols-2">
          <Dropdown items={agentItems(agents, false).slice(1)} value={agentId} onChange={setAgentId} title="Agent" trigger={agent === undefined ? <span className="truncate">Choose an agent</span> : <AssigneeLabel agent={agent} />} />
          <Dropdown
            items={[{ value: "", label: "No project" }, ...projects.map((one) => ({ value: one.id, label: one.name }))]}
            value={project?.id ?? ""}
            onChange={setProjectId}
            title="Project"
            trigger={<span className="truncate">{project?.name ?? "No project"}</span>}
          />
        </div>
      </form>
    </Modal>
  );
}
