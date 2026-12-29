import { Bell, Bot, ClipboardList, Layers, UserRound } from "lucide-react";
import type { ComponentType } from "react";
import { isBuiltin, type Builtin } from "./places";

type IconType = ComponentType<{ size?: number | string; className?: string; "aria-hidden"?: boolean }>;

/** One icon to a built-in view, and one to every saved view. */
export const VIEW_ICON: Record<Builtin, IconType> = { all: ClipboardList, mine: UserRound, working: Bot, subscribed: Bell };
export const SAVED_ICON: IconType = Layers;
export const viewIcon = (id: string): IconType => (isBuiltin(id) ? VIEW_ICON[id] : SAVED_ICON);
