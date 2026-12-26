import { ArrowLeft, Plus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button, Icon, IconButton } from "../../ui/bits";
import { useApp } from "../context";
import { PageBody } from "../parts";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { Trail } from "../shell/Trail";
import type { SquadBody } from "./api";
import { SquadFields, toSquads } from "./SquadPage";

export function NewSquad(): ReactNode {
  const { store, state } = useApp();
  const [value, setValue] = useState<Required<SquadBody>>({ name: "", description: "", instructions: "", routing: "leader", leaderId: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const problem = value.name.trim() === "" ? "Give it a name." : value.leaderId === "" ? "Choose a leader." : null;

  const create = async (): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined || problem !== null || busy) return;
    setBusy(true);
    setError(null);
    try {
      const made = await store.client.squads.create(w, value);
      await store.loadSquads();
      go(href.squad(made.id));
    } catch (cause) {
      setBusy(false);
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(errorText(cause));
    }
  };

  return (
    <>
      <PageHeader
        title={
          <Trail parent="Squads" to={href.page("team", "squads")}>
            <span className="truncate">New squad</span>
          </Trail>
        }
        back={<IconButton icon={ArrowLeft} label="All squads" size="bar" onClick={toSquads} />}
      />
      <PageBody>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <SquadFields value={value} set={(key, next) => setValue((held) => ({ ...held, [key]: next }))} />
          <p className="text-xs text-faint">Members are added once it is made.</p>
          {error !== null && <p role="alert" className="text-xs text-danger">{error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" type="submit" tone="primary" disabled={problem !== null || busy}>
              <Icon as={Plus} size={14} />
              Create
            </Button>
            {problem !== null && <span className="text-xs text-faint">{problem}</span>}
          </div>
        </form>
      </PageBody>
    </>
  );
}
