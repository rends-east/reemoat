import { Plus, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, FIELD, Icon, IconButton } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { useApp } from "../context";
import type { AgentDetail } from "../types";
import { masked, mayOf, shownArgs, WHY_OWNER } from "./model";

export function ArgsTab({ agent, onSaved }: { agent: AgentDetail; onSaved: (agent: AgentDetail) => void }): ReactNode {
  const { store } = useApp();
  const may = mayOf(agent).secrets;
  const saved = agent.args ?? [];
  const [edited, setEdited] = useState<string[] | null>(null);
  const args = edited ?? saved;

  if (!may) {
    // Masked again here, so that nothing held by this page is ever drawn as it is for who may not read it.
    const shown = shownArgs(saved);
    return (
      <div className="flex flex-col gap-2">
        <p className="text-xs text-muted">{WHY_OWNER}</p>
        {shown.length === 0 ? <p className="text-sm text-muted">No arguments.</p> : <pre className="rounded-md bg-raised p-3 font-mono text-xs whitespace-pre-wrap wrap-anywhere">{shown.join("\n")}</pre>}
        {masked(shown) && <p className="text-xs text-muted">**** stands for a value that is hidden, and is not the argument itself.</p>}
      </div>
    );
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void store.act(async (w) => {
          onSaved(await store.client.agent.patch(w, agent.id, { args }));
          setEdited(null);
        });
      }}
      className="flex flex-col gap-2"
    >
      <p className="text-xs text-muted">Added to the command of its runtime, one argument a line.</p>
      {args.map((one, at) => (
        <div key={at} className="flex min-w-0 items-center gap-2">
          <input {...VERBATIM_FIELD} autoComplete="off" aria-label={`Argument ${at + 1}`} maxLength={4096} value={one} onChange={(event) => setEdited(args.map((held, i) => (i === at ? event.target.value : held)))} className={`${FIELD} min-w-0 flex-1 font-mono`} />
          <IconButton icon={X} label={`Remove argument ${at + 1}`} size="sm" onClick={() => setEdited(args.filter((_, i) => i !== at))} />
        </div>
      ))}
      {args.length === 0 && <p className="text-sm text-muted">No arguments.</p>}
      {args.length < 64 && (
        <span>
          <Button size="sm" onClick={() => setEdited([...args, ""])}>
            <Icon as={Plus} size={13} />
            Add an argument
          </Button>
        </span>
      )}
      {edited !== null && JSON.stringify(edited) !== JSON.stringify(saved) && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" type="submit" tone="primary">Save</Button>
          <Button size="sm" tone="ghost" onClick={() => setEdited(null)}>Discard changes</Button>
        </div>
      )}
    </form>
  );
}
