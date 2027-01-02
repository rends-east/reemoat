import { UserRound } from "lucide-react";
import { useId, type ReactNode } from "react";
import { Icon } from "./Icon.js";

export function Unset({ label, flush = false }: { label: string; flush?: boolean }): ReactNode {
  const cut = useId();
  return (
    <span data-unset="" title={label} className={`relative inline-flex size-5 shrink-0 items-center justify-center text-muted group-hover/quiet:text-fg group-focus-visible/quiet:text-fg group-aria-expanded/quiet:text-fg group-active/quiet:text-fg ${flush ? "-ml-[0.34375rem]" : ""}`}>
      <span aria-hidden="true" className="tap absolute top-1/2 left-1/2 size-6 -translate-x-1/2 -translate-y-1/2 rounded-full group-hover/quiet:bg-hover group-focus-visible/quiet:bg-hover group-active/quiet:bg-chosen group-aria-expanded/quiet:bg-chosen" />
      <svg aria-hidden="true" viewBox="0 0 20 20" className="absolute inset-0 size-5">
        <mask id={cut} maskUnits="userSpaceOnUse" x="0" y="0" width="20" height="20">
          <rect width="20" height="20" fill="white" />
          <circle cx="17.07" cy="17.07" r="5.25" fill="black" />
        </mask>
        <g mask={`url(#${cut})`}>
          <g transform="translate(4 4)">
            <Icon as={UserRound} size={12} />
          </g>
        </g>
      </svg>
      <svg aria-hidden="true" viewBox="0 0 7.5 7.5" className="absolute top-[13.32px] left-[13.32px] size-[7.5px] fill-none stroke-brand group-hover/quiet:stroke-brand-hover group-focus-visible/quiet:stroke-brand-hover group-aria-expanded/quiet:stroke-brand-hover group-active/quiet:stroke-brand-hover">
        <path d="M0.875 3.75h5.75M3.75 0.875v5.75" strokeWidth={1.75} strokeLinecap="round" />
      </svg>
      <span className="sr-only">{label}</span>
    </span>
  );
}
