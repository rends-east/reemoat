import { BookOpen } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "../../ui/bits";
import { useApp } from "../context";
import { href } from "../route";
import { pickedSkills } from "../talk";

const CHIP = "inline-flex max-w-full items-center gap-1 rounded-full bg-raised px-2 py-0.5 text-2xs";

/** The skills a text picked: a link for whoever sees one, its name alone for everybody else. */
export function SkillChips({ text, className = "" }: { text: string; className?: string }): ReactNode {
  const { state } = useApp();
  const picked = pickedSkills(text);
  if (picked.length === 0) return null;
  return (
    <ul aria-label="Skills picked" className={`flex flex-wrap gap-1 ${className}`}>
      {picked.map((one) => {
        const seen = state.skills?.find((skill) => skill.id === one.id);
        const words = (
          <>
            <Icon as={BookOpen} size={11} />
            <bdi className="truncate">{seen?.name ?? one.name}</bdi>
          </>
        );
        return (
          <li key={one.id} className="max-w-full">
            {seen === undefined ? (
              <span className={CHIP}>{words}</span>
            ) : (
              <a href={href.skill(one.id)} className={`tap ${CHIP} hover:underline`}>{words}</a>
            )}
          </li>
        );
      })}
    </ul>
  );
}
