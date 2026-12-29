import { findProperty, noProperty, propertiesFull, propertyWords, readPropertyName, readPropertyOptions, readPropertyValue, type PropertyRead } from "@reemoat/protocol";
import { ApiError } from "../http";
import type { TeamClient } from "./api";
import { DEMO_PROPERTIES } from "./demoData";
import { LABEL_COLORS, type Member, type PropertyValues, type Task, type TeamProperty } from "./types";

type PropertyCalls = Pick<TeamClient, "properties" | "createProperty" | "patchProperty" | "deleteProperty">;

interface World {
  tasks: Task[];
  changed(task: Task): void;
  members(): Promise<Member[]>;
  publish(event: { kind: "property.created" | "property.changed"; data: TeamProperty } | { kind: "property.deleted"; data: { id: string } }): void;
}

export interface DemoProperties {
  calls: PropertyCalls;
  /** The values a task is shown with: those of living properties. */
  living(values: PropertyValues | undefined): PropertyValues;
  /** The values after `wanted`, or the server's refusal of it. */
  read(values: PropertyValues | undefined, wanted: Record<string, unknown>): Promise<PropertyValues>;
  /** What the history says of a change. */
  changes(before: PropertyValues | undefined, after: PropertyValues | undefined): Record<string, unknown>[];
  dropPerson(userId: string): void;
}

function held<T>(read: PropertyRead<T>): T {
  if (read.ok) return read.value;
  throw new ApiError(read.status, read.code, read.error, read.detail);
}

export function demoProperties({ tasks, changed, members, publish }: World): DemoProperties {
  const all: TeamProperty[] = structuredClone(DEMO_PROPERTIES);
  let people: { id: string; name: string; email: string | null }[] = [];
  let serial = 0;
  const know = async (): Promise<void> => void (people = (await members()).map((one) => ({ id: one.userId, name: one.name, email: one.email })));
  const living = (): TeamProperty[] => all.filter((one) => !one.archived).sort((a, b) => a.position - b.position);
  const holders = (id: string): Task[] => tasks.filter((task) => task.properties?.[id] !== undefined);
  const counted = (property: TeamProperty): TeamProperty => ({
    ...property,
    tasks: holders(property.id).length,
    options: property.options.map((option) => ({ ...option, tasks: holders(property.id).filter((task) => task.properties?.[property.id] === option.id).length })),
  });
  const found = (id: string): TeamProperty => {
    const property = all.find((one) => one.id === id);
    if (property === undefined) throw new ApiError(404, "not_found", "not found");
    return property;
  };
  const roomFor = (): void => {
    const full = propertiesFull(living().length);
    if (full !== null) held(full);
  };
  const options = (type: TeamProperty["type"], raw: unknown, before: TeamProperty["options"], used: (id: string) => number): TeamProperty["options"] =>
    held(readPropertyOptions(type, raw, before, LABEL_COLORS, used, () => `o_new${(serial += 1)}`));

  return {
    calls: {
      properties: async () => [...living(), ...all.filter((one) => one.archived)].map(counted),
      createProperty: async (_w, input) => {
        const name = held(readPropertyName(input.name, living(), null));
        roomFor();
        const made: TeamProperty = { id: `pr_new${(serial += 1)}`, name, type: input.type, options: options(input.type, input.options, [], () => 0), position: living().length, archived: false };
        all.push(made);
        publish({ kind: "property.created", data: structuredClone(made) });
        return counted(made);
      },
      patchProperty: async (_w, id, patch) => {
        const property = found(id);
        const archived = patch.archived ?? property.archived;
        const restored = property.archived && !archived;
        const name = patch.name === undefined && !restored ? property.name : held(readPropertyName(patch.name ?? property.name, living(), id));
        if (restored) roomFor();
        const next = patch.options === undefined ? property.options : options(property.type, patch.options, property.options, (option) => holders(id).filter((task) => task.properties?.[id] === option).length);
        const order = living().filter((one) => one.id !== id);
        const moved = archived !== property.archived;
        const at = patch.position ?? (property.archived ? order.length : property.position);
        Object.assign(property, { name, options: next, archived });
        if (!archived) order.splice(Math.min(at, order.length), 0, property);
        order.forEach((one, index) => {
          if (one.position === index && one.id !== id) return;
          one.position = index;
          publish({ kind: "property.changed", data: structuredClone(one) });
        });
        if (archived) publish({ kind: "property.changed", data: structuredClone(property) });
        if (moved) holders(id).forEach(changed);
        return counted(property);
      },
      deleteProperty: async (_w, id) => {
        const property = found(id);
        if (!property.archived) throw new ApiError(409, "not_archived", "archive it first");
        for (const task of holders(id)) delete task.properties![id];
        all.splice(all.indexOf(property), 1);
        publish({ kind: "property.deleted", data: { id } });
      },
    },
    living: (values) => Object.fromEntries(Object.entries(values ?? {}).filter(([id]) => all.some((one) => one.id === id && !one.archived))),
    read: async (values, wanted) => {
      await know();
      const next = { ...values };
      for (const [ref, raw] of Object.entries(wanted)) {
        const property = findProperty(all, ref);
        if (property === undefined) held(noProperty(all, ref));
        else {
          const value = held(readPropertyValue(property, raw, people));
          if (value === null) delete next[property.id];
          else next[property.id] = value;
        }
      }
      return next;
    },
    changes: (before, after) =>
      all.flatMap((property) => {
        const [from, to] = [before?.[property.id], after?.[property.id]];
        if (from === to) return [];
        const words = (value: typeof from): string | null => (value === undefined ? null : propertyWords(property, value, people));
        const ids = property.type === "person" ? { ...(from !== undefined && { fromId: from }), ...(to !== undefined && { toId: to }) } : {};
        return [{ propertyId: property.id, name: property.name, type: property.type, from: words(from), to: words(to), ...ids }];
      }),
    dropPerson: (userId) => {
      for (const property of all.filter((one) => one.type === "person")) {
        for (const task of holders(property.id).filter((one) => one.properties?.[property.id] === userId)) {
          delete task.properties![property.id];
          changed(task);
        }
      }
    },
  };
}
