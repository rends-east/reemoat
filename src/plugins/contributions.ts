import {
  AGENT_IDS,
  findOnPath,
  type CatalogueState,
  type ContributedHarness,
} from "../acp/agents.js";
import { installedMoreIds, isMoreAgentId } from "../acp/more.js";
import {
  declaredEndpoints,
  isBuiltinSystemId,
  SYSTEM_IDS,
  SYSTEMS,
  type MachineCatalogue,
  type SystemConfig,
} from "../acp/systems.js";
import { contributedId } from "./manifest.js";
import type { InstalledPlugin } from "./store.js";

export class Contributions implements MachineCatalogue {
  private harnesses = new Map<string, ContributedHarness>();
  private systems = new Map<string, SystemConfig>();
  private declaredHarnesses = new Set<string>();
  private declaredSystems = new Set<string>();

  constructor(
    installed: readonly InstalledPlugin[] = [],
    private readonly hidden: ReadonlySet<string> = new Set(),
  ) {
    this.refresh(installed);
  }

  refresh(installed: readonly InstalledPlugin[]): void {
    const harnesses = new Map<string, ContributedHarness>();
    const systems = new Map<string, SystemConfig>();
    const declaredHarnesses = new Set<string>();
    const declaredSystems = new Set<string>();
    for (const plugin of [...installed].sort((a, b) => a.id.localeCompare(b.id))) {
      const by = { pluginId: plugin.id, pluginName: plugin.manifest.name };
      for (const one of plugin.manifest.contributes.harnesses) {
        const id = contributedId(plugin.id, one.id);
        declaredHarnesses.add(id);
        if (!plugin.enabled) continue;
        harnesses.set(id, {
          id,
          pluginId: plugin.id,
          pluginName: plugin.manifest.name,
          name: one.name,
          command: one.command,
          args: one.args,
          envNames: one.envNames,
          routedModelEnv: one.routedModelEnv,
          authHint: one.authHint,
        });
      }
      for (const one of plugin.manifest.contributes.systems) {
        const id = contributedId(plugin.id, one.id);
        declaredSystems.add(id);
        if (!plugin.enabled) continue;
        systems.set(id, {
          displayName: one.name,
          apiType: one.apiType,
          endpoints: declaredEndpoints(one.apiType, one.baseUrl),
          authHeader: one.authHeader,
          nativeHarness: one.nativeHarness === null ? null : contributedId(plugin.id, one.nativeHarness),
          loginVia: one.loginVia === null ? null : contributedId(plugin.id, one.loginVia),
          models: one.models,
          nativeModelPrefix: one.nativeModelPrefix,
          keyEnv: one.keyEnv,
          signIn: null,
          contributedBy: by,
        });
      }
    }
    this.harnesses = harnesses;
    this.systems = systems;
    this.declaredHarnesses = declaredHarnesses;
    this.declaredSystems = declaredSystems;
  }

  harness(id: string): ContributedHarness | null {
    return this.harnesses.get(id) ?? null;
  }

  harnessIds(): readonly string[] {
    return [...AGENT_IDS, ...installedMoreIds(findOnPath), ...this.harnesses.keys()];
  }

  harnessState(id: string): CatalogueState {
    if ((AGENT_IDS as readonly string[]).includes(id) || isMoreAgentId(id)) return "enabled";
    return this.stateOf(id, this.harnesses.has(id), this.declaredHarnesses);
  }

  system(id: string): SystemConfig | null {
    if (this.hidden.has(id)) return null;
    if (isBuiltinSystemId(id)) return SYSTEMS[id];
    return this.systems.get(id) ?? null;
  }

  systemIds(): readonly string[] {
    return [...SYSTEM_IDS.filter((id) => !this.hidden.has(id)), ...this.systems.keys()];
  }

  systemState(id: string): CatalogueState {
    if (this.hidden.has(id)) return "unknown";
    if (isBuiltinSystemId(id)) return "enabled";
    return this.stateOf(id, this.systems.has(id), this.declaredSystems);
  }

  private stateOf(id: string, live: boolean, declared: ReadonlySet<string>): CatalogueState {
    if (live) return "enabled";
    return declared.has(id) ? "disabled" : "unknown";
  }

}
