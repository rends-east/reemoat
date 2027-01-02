import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { AgentAvatar } from "../parts";
import type { Agent } from "../types";
import { BubbleLife } from "./bubbleLife";

const SIGN = 28;

export function SoapBubble({ agent, burst }: { agent: Agent | undefined; burst: boolean }): ReactNode {
  const seat = useRef<HTMLDivElement>(null);
  const floating = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const sign = useRef<HTMLDivElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const shark = useRef<HTMLCanvasElement>(null);
  const foam = useRef<HTMLCanvasElement>(null);
  const life = useRef<BubbleLife | null>(null);
  useLayoutEffect(() => {
    if (seat.current === null || floating.current === null || canvas.current === null || sign.current === null || front.current === null || shark.current === null || foam.current === null) return;
    const made = BubbleLife.on({ seat: seat.current, floating: floating.current, canvas: canvas.current, sign: sign.current, front: front.current, shark: shark.current, foam: foam.current });
    life.current = made;
    return () => made.stop();
  }, []);
  useEffect(() => {
    if (burst) life.current?.pop();
    else life.current?.back();
  }, [burst]);
  return (
    <div ref={seat} aria-hidden="true" className="pointer-events-none relative">
      <div ref={floating} className="absolute top-0">
        <canvas ref={canvas} className="absolute" />
        <div ref={sign} className="absolute top-0 left-0 flex">
          <div className="flex">
            <div className="flex">
              <AgentAvatar agent={agent} size={SIGN} />
            </div>
          </div>
          <div className="absolute top-0 left-0 flex opacity-40">
            <div className="flex">
              <AgentAvatar agent={agent} size={SIGN} />
            </div>
          </div>
        </div>
        <canvas ref={front} className="absolute" />
        <canvas ref={foam} className="absolute" />
        <canvas ref={shark} className="absolute top-0 left-0" />
      </div>
    </div>
  );
}
