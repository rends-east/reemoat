import type { ReactNode } from "react";
import { useApp } from "../context";
import { href } from "../route";
import { GITHUB_GIT_TOO_OLD, GITHUB_UNAVAILABLE, whyWords } from "./model";
import type { Given } from "./types";

export function GivenList({ given }: { given: Given }): ReactNode {
  const { state } = useApp();
  const tools = given.servers ?? [];
  return (
    <section aria-label="What the agent was given" className="mt-2 rounded-md bg-surface px-3 py-2 text-xs">
      <h4 className="font-semibold">Given to the agent</h4>
      {given.skills.length === 0 && tools.length === 0 && given.not.length === 0 && <p className="text-muted">No skills or tools.</p>}
      {given.skills.length > 0 && (
        <p className="wrap-anywhere">
          Skills:{" "}
          {given.skills.map((one, at) => {
            const skill = state.skills?.find((held) => held.id === one.id);
            return (
              <span key={one.id}>
                {at > 0 && ", "}
                {skill === undefined ? "a skill you do not see" : <a href={href.skill(one.id)} className="underline underline-offset-2">{skill.name}</a>}
              </span>
            );
          })}
        </p>
      )}
      {tools.length > 0 && <p className="wrap-anywhere">Tools: {tools.join(", ")}</p>}
      {given.not.length > 0 && (
        <ul className="text-muted">
          {given.not.map((one) => (
            <li key={`${one.name}:${one.why}`} className="wrap-anywhere">
              {one.why === "github_unavailable" ? GITHUB_UNAVAILABLE : one.why === "git_too_old" ? GITHUB_GIT_TOO_OLD : `Left out: ${one.name}, because ${whyWords(one.why)}`}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
