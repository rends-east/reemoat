import { FormGroup, FormRow, IconButton, ListRow, Text } from "@reemoat/ui";
import { Pencil, Trash2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button, Empty, TwoStep } from "../../ui/bits";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { Section } from "../people/TeamPage";
import type { PlaceBody, Project, ProjectPlace } from "../types";
import { PlaceDialog, placeModeName } from "./PlaceDialog";

const PLACE_REFUSALS: Record<string, string> = {
  place_exists: "The project has a folder on that machine already.",
  machine_not_yours: "Only the machine's owner may add a folder on it.",
  machine_not_found: "That machine has not connected here.",
  forbidden: "Only the machine's owner may change this folder.",
};

/** The project's folders on people's machines, one a machine; absent where there is none to show or to add. */
export function ProjectFolders({ project }: { project: Project }): ReactNode {
  const { store, state } = useApp();
  const projectId = project.id;
  const w = state.workspace?.id;
  const [list, setList] = useState<ProjectPlace[] | "failed" | null>(null);
  const [turn, setTurn] = useState(0);
  const [editing, setEditing] = useState<ProjectPlace | "new" | null>(null);
  useEffect(() => {
    if (w === undefined) return;
    let live = true;
    store.client.projectPlaces(w, projectId).then(
      (places) => live && setList(places),
      (cause) => {
        if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
        else if (live) setList("failed");
      },
    );
    return () => {
      live = false;
    };
    // A change of places is told as a change of the project.
  }, [store, w, projectId, project, turn]);
  const reload = (): void => setTurn((was) => was + 1);
  const mine = state.machines.filter((one) => one.mine);
  const places = Array.isArray(list) ? list : [];
  const free = mine.filter((one) => places.every((place) => place.machineId !== one.id));
  if (list === null || w === undefined || (list !== "failed" && places.length === 0 && mine.length === 0)) return null;

  const refused = (cause: unknown): string => {
    if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
    return (ApiError.isApiError(cause) ? PLACE_REFUSALS[cause.code] : undefined) ?? errorText(cause);
  };
  const remove = async (id: string): Promise<void> => {
    try {
      await store.client.removePlace(w, projectId, id);
    } catch (cause) {
      toast("error", refused(cause));
    }
    reload();
  };
  const save = async (body: PlaceBody): Promise<string | null> => {
    try {
      if (editing === "new" || editing === null) await store.client.addPlace(w, projectId, body);
      else await store.client.changePlace(w, projectId, editing.id, body);
    } catch (cause) {
      return refused(cause);
    }
    reload();
    return null;
  };

  return (
    <Section title="Folders">
      {list === "failed" ? (
        <Empty failed action={<Button size="sm" onClick={reload}>Retry</Button>}>The folders did not load.</Empty>
      ) : (
        <FormGroup>
          {places.map((one) => (
            <Row key={one.id} place={one} onEdit={() => setEditing(one)} onRemove={() => remove(one.id)} />
          ))}
          {free.length > 0 && <FormRow kind="act" label="Add a folder…" onPress={() => setEditing("new")} />}
        </FormGroup>
      )}
      {editing !== null && (
        <PlaceDialog
          machines={editing === "new" ? free : mine.filter((one) => one.id === editing.machineId)}
          old={editing === "new" ? null : { machineId: editing.machineId, path: editing.path ?? "", mode: editing.mode, label: editing.label }}
          onSave={save}
          onClose={() => setEditing(null)}
        />
      )}
    </Section>
  );
}

function Row({ place, onEdit, onRemove }: { place: ProjectPlace; onEdit: () => void; onRemove: () => Promise<void> }): ReactNode {
  const [armed, setArmed] = useState(false);
  const words = `${place.label} on ${place.machineName}`;
  return (
    <ListRow title={<span className="wrap-anywhere">{words}</span>} {...(place.path !== null && { note: place.path })} aside={<Text tone="muted">{placeModeName(place.mode)}</Text>}>
      {!armed && place.path !== null && <IconButton icon={Pencil} label={`Edit ${words}`} onClick={onEdit} />}
      <TwoStep
        armed={armed}
        onArm={setArmed}
        question="Take this folder off the project?"
        act={{ label: "Remove", danger: true, icon: Trash2 }}
        onAct={onRemove}
        rest={<IconButton icon={Trash2} label={`Remove ${words}`} onClick={() => setArmed(true)} />}
        className={armed ? "basis-full" : ""}
      />
    </ListRow>
  );
}
