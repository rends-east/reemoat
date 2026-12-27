export {
  LAYER,
  currentLayers,
  decisionShortcutsEnabled,
  escapeAction,
  keysFree,
  layerRank,
  shortcutsEnabled,
  useDismissible,
  type Layer,
  type LayerKind,
} from "@reemoat/ui";

/** Whole-segment match; must list every route `isSheet` in `nav.ts` holds. */
export function isOverlayPath(pathname: string): boolean {
  const first = pathname.split("/")[1] ?? "";
  return (
    first === "settings" ||
    first === "new" ||
    first === "task" ||
    first === "agent" ||
    first === "p" ||
    first === "plugins"
  );
}
