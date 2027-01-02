import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { check } from "./webcheck.env.js";

const SCENE = fileURLToPath(new URL("../src/team/scene/", import.meta.url));
const read = (file: string): string => readFileSync(file, "utf8");
const imports = (file: string): string[] => [...read(file).matchAll(/from "(\.[^"]+)"|import "(\.[^"]+)"/g)].map((one) => one[1] ?? one[2] ?? "");

function reach(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen;
  seen.add(file);
  if (file.endsWith(".css")) return seen;
  for (const name of imports(file)) {
    const at = join(dirname(file), name.replace(/\.js$/, ""));
    for (const ending of ["", ".tsx", ".ts"]) {
      if (/\.(css|tsx?)$/.test(at + ending) && existsSync(at + ending) && (at + ending).startsWith(SCENE)) reach(at + ending, seen);
    }
  }
  return seen;
}

const styled = (css: string): string[] => [...css.matchAll(/\.(sc-[\w-]+)/g)].map((one) => one[1] ?? "");
const used = (text: string): string[] => [...text.matchAll(/\b(sc-[\w-]+)/g)].map((one) => one[1] ?? "");

process.stdout.write("\nscenes: each film stands alone\n");
{
  const films = readdirSync(join(SCENE, "films")).filter((name) => name.endsWith(".tsx")).map((name) => join(SCENE, "films", name));
  const every = new Set(readdirSync(SCENE, { recursive: true }).map(String).filter((name) => name.endsWith(".css")).flatMap((name) => styled(read(join(SCENE, name)))));
  const common = styled(read(join(SCENE, "scene.css")));
  const bare = films.flatMap((film) => {
    const files = [...reach(film)];
    const held = new Set([...common, ...files.filter((file) => file.endsWith(".css")).flatMap((file) => styled(read(file)))]);
    const wanted = new Set(files.filter((file) => file.startsWith(join(SCENE, "films")) && !file.endsWith(".css")).flatMap((file) => used(read(file))));
    return [...wanted].filter((name) => every.has(name) && !held.has(name)).map((name) => `${film.slice(SCENE.length)}: ${name}`);
  });
  check("there are films to look at", films.length > 10, true);
  check("no film wears a look that only another film's sheet holds", bare, []);
  const parts = new Set(readdirSync(join(SCENE, "parts")).filter((name) => name.endsWith(".tsx")).flatMap((name) => used(read(join(SCENE, "parts", name)))));
  check("a common part's look stands in the common sheet", [...parts].filter((name) => every.has(name) && !common.includes(name)), []);
  const split = films.concat(readdirSync(SCENE, { recursive: true }).map(String).filter((name) => name.endsWith(".css") && name !== "scene.css").map((name) => join(SCENE, name)))
    .filter((file) => file.endsWith(".css")).flatMap((file) => [...read(file).matchAll(/(?:^|\})\s*(\.sc-[\w-]+)\s*\{/g)].map((one) => (one[1] ?? "").slice(1)).filter((name) => parts.has(name)).map((name) => `${file.slice(SCENE.length)}: ${name}`));
  check("no film's own sheet dresses a common part", split, []);
  const sheet = read(join(SCENE, "scene.css"));
  const round = new Set([...sheet.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((one) => /border-radius/.test(one[2] ?? "")).flatMap((one) => styled(one[1] ?? "")));
  check("an opened window has round corners, its ground and what it holds alike", ["sc-window", "sc-window-shade"].filter((name) => !round.has(name)), []);
}
