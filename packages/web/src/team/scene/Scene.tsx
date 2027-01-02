import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Painter } from "./draw";
import { Pointer } from "./parts/pieces";
import type { Frame } from "./parts/timeline";
import { Player } from "./player";
import { fetchFilm, heldFilm } from "./shelf";

export interface Film {
  length: number;
  tall?: boolean;
  frameAt(time: number): Frame;
  stillFrame(): Frame;
  World(): ReactNode;
}

export function Scene({ name, onPress, at, under }: { name: string; onPress?: () => void; at?: number; under?: ReactNode }): ReactNode {
  const held = useRef<HTMLDivElement | null>(null);
  const [, arrived] = useState(0);
  const late = useRef<string | null>(null);
  const film = heldFilm(name);
  if (film === null) late.current = name;

  useEffect(() => {
    if (heldFilm(name) !== null) return;
    let live = true;
    fetchFilm(name).then(
      () => live && arrived((turn) => turn + 1),
      () => {},
    );
    return () => void (live = false);
  }, [name]);

  useLayoutEffect(() => {
    if (film === null || late.current !== name) return;
    held.current?.querySelector(".sc-film")?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: "ease-out" });
    late.current = null;
  }, [film, name]);

  useLayoutEffect(() => {
    const frame = held.current;
    if (frame === null || film === null) return;
    const painter = Painter.on(frame.parentElement!);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let stop = (): void => {};
    const start = (): void => {
      stop();
      stop = () => {};
      if (at !== undefined) return painter.paint(film.frameAt(at));
      if (still.matches) return painter.paint(film.stillFrame());
      painter.paint(film.frameAt(0));
      stop = Player.start(frame, film.length, (time) => painter.paint(film.frameAt(time)));
    };
    start();
    still.addEventListener("change", start);
    return () => {
      stop();
      still.removeEventListener("change", start);
    };
  }, [film, at]);

  return (
    <div className={`sc-room ${under === undefined ? "" : "sc-fill"} ${film?.tall === true ? "sc-tall" : ""}`}>
      <div ref={held} className="sc-frame" aria-hidden="true" data-scene={name} onClick={onPress}>
        <div inert>
          <div className="sc-stage">
            {film !== null && (
              <div key={name} className="sc-film">
                <div className="sc-world" data-n="world">
                  <film.World />
                </div>
                <Pointer />
              </div>
            )}
          </div>
        </div>
      </div>
      {under}
    </div>
  );
}
