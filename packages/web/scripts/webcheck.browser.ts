import { readFileSync, readdirSync, statSync } from "node:fs";
import { check, report, storage } from "./webcheck.env.js";
import { stripComments } from "./webcheck.source.js";

process.stdout.write("\nwhat the page may reach in a browser\n");

const SRC = new URL("../src/", import.meta.url);
const src = (rel: string): string => readFileSync(new URL(rel, SRC), "utf8");

function sources(): string[] {
  const out: string[] = [];
  const walk = (dir: string, base: string): void => {
    for (const entry of readdirSync(new URL(dir, SRC))) {
      const path = `${dir}${entry}`;
      if (statSync(new URL(path, SRC)).isDirectory()) walk(`${path}/`, `${base}${entry}/`);
      else if (/\.tsx?$/.test(entry)) out.push(`${base}${entry}`);
    }
  };
  walk("", "");
  return out;
}

const files = sources();
report("there are files to sweep at all", files.length >= 50, `${files.length} modules under src/`);

{
  // Root-relative literals only: the shell's loopback navigation allowance is debug-only, and no CSP directive constrains a location change.
  const sites: string[] = [];
  for (const file of files) {
    const body = stripComments(src(file));
    for (const match of body.matchAll(/location\.(?:assign\(|replace\(|href\s*=)\s*([^;)]*)/g)) {
      sites.push(`${file}: ${(match[1] ?? "").trim()}`);
    }
  }
  report(
    "the sweep sees a replace as a navigation",
    /location\.(?:assign\(|replace\(|href\s*=)/.test('window.location.replace("/")'),
    "positive control",
  );
  report("there are navigations to check", sites.length > 0, `${sites.length} assignments`);
  check(
    "every navigation this app makes is a root-relative literal",
    // The two exceptions go to another program's address.
    sites.filter((site) => !/:\s*"\/[^"]*"$/.test(site) && site !== "team/apps/connect.ts: url" && site !== "team/connections/ConsentPage.tsx: address"),
    [],
  );
}

{
  const download = stripComments(src("ui/download.ts"));
  check(
    "the download seam still re-types the blob",
    /new Blob\(\[blob\], \{ type: "application\/octet-stream" \}\)/.test(download),
    true,
  );
  check(
    "nothing in this app opens a URL in a new browsing context",
    files.filter((f) => /window\.open\(/.test(stripComments(src(f)))),
    [],
  );
  check(
    "and nothing binds an iframe to one",
    files.filter((f) => /<iframe[^>]*\bsrc=\{/.test(stripComments(src(f)))),
    [],
  );

  // A blob: URL inherits this origin, which holds reemoat.credential: it may reach an anchor only as a save (Q5.71).
  const objectUrls = files.filter((f) => /URL\.createObjectURL\(/.test(stripComments(src(f)))).sort();
  // An agent's avatar is read with the credential and drawn by an <img> alone, never an anchor.
  check("object URLs are made in three files", objectUrls, ["team/agents/Avatar.tsx", "ui/ImagePreview.tsx", "ui/download.ts"]);
  check("and neither names a target", objectUrls.filter((f) => /\btarget\b/.test(stripComments(src(f)))), []);
  check(
    "the one anchor built in script is download.ts's",
    files.filter((f) => /createElement\(\s*["'`]a["'`]\s*\)/.test(stripComments(src(f)))),
    ["ui/download.ts"],
  );
  check("and it is told to save before it is clicked", /anchor\.download = filename;[\s\S]*anchor\.click\(\);/.test(download), true);
  check("no script gives any element a target", files.filter((f) => /\.target\s*=\s*["'`]|setAttribute\(\s*["'`]target/.test(stripComments(src(f)))), []);

  const clipboard = stripComments(src("../../ui/src/clipboard.ts"));
  check("the clipboard seam still carries its fallback", /execCommand\("copy"\)/.test(clipboard), true);
  const links = stripComments(src("ui/links.ts"));
  check("the openable scheme list is still exactly three", /new Set\(\["http:", "https:", "mailto:"\]\)/.test(links), true);
}

const cp = await import("../src/cp.js");

process.stdout.write("\nthe credential, in a browser\n");
{
  storage.clear();
  cp.setSession("rs_browser");
  check("a session is written under the new name", storage.get("reemoat.credential"), "rs_browser");
  check("and read back from memory", cp.currentCredential()?.value, "rs_browser");
  cp.clearSession();
  check("clearing removes it rather than blanking it", storage.has("reemoat.credential"), false);
}

{
  const OS_WORD = /\bmacOS\b|\bWindows\b|\bLinux\b/;
  const walk = (dir: URL, prefix: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = `${prefix}${entry.name}`;
      if (entry.isDirectory()) return walk(new URL(`${entry.name}/`, dir), `${path}/`);
      if (!/\.tsx?$/.test(entry.name)) return [];
      return OS_WORD.test(stripComments(readFileSync(new URL(entry.name, dir), "utf8"))) ? [path] : [];
    });

  const bootstrap = readFileSync(new URL("../../../deploy/bootstrap.sh", import.meta.url), "utf8");
  const detect = bootstrap.slice(bootstrap.indexOf("detect_platform"));
  check("the bootstrap sweep found its own function", detect.length > 0, true);
  check("the installer still accepts exactly the two this names", [/Darwin\)/.test(detect), /Linux\)/.test(detect)], [true, true]);
  const enrollment = stripComments(readFileSync(new URL("../src/enrollment.ts", import.meta.url), "utf8"));
  check("and the clause beside the command names no third", /AGENT_HOST_OS = "macOS or Linux"/.test(enrollment), true);
}
