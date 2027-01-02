import type { ReactNode } from "react";
import { Scene } from "../team/scene/Scene";

export const title = "Scene";

export default function Scenes(): ReactNode {
  const asked = new URLSearchParams(window.location.search);
  const at = asked.get("at");
  return (
    <div data-room="" className="flex w-full max-w-115 flex-col">
      <Scene name={asked.get("scene") ?? "tasks"} {...(at !== null && { at: Number(at) })} />
    </div>
  );
}
