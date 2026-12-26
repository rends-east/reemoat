import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

process.stdout.write("\nthere is no Agent links screen (Q3.676)\n");
{
  const { existsSync, readdirSync, readFileSync: read } = await import("node:fs");

  const root = new URL("../src/", import.meta.url);
  check("the screen's file is gone", existsSync(new URL("ui/settings/MachineLinksSection.tsx", root)), false);
  const walk = (dir: URL): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? walk(new URL(`${entry.name}/`, dir)) : /\.tsx?$/.test(entry.name) ? [new URL(entry.name, dir).pathname] : [],
    );
  const mentions = walk(root).filter((file) => /Agent links|MachineLinksSection|agentLinksPath|resyncLinks|revokeLink|machineLinks\(/.test(stripComments(read(file, "utf8"))));
  check("nothing in the client names it, draws it or calls for it", mentions, []);

  const cp = stripComments(srcFile("cp.ts"));
  const daemon = stripComments(srcFile("daemon.ts"));
  check(
    "the client asks the control plane only to mint links, and the daemon only to take them",
    [
      (cp.match(/\/links`/g) ?? []).length,
      /`\/v1\/links\//.test(cp),
      (daemon.match(/"\/peers\/links"/g) ?? []).length,
      /request\("\/peers\/links", \{ method: "PUT"/.test(daemon),
    ],
    [1, false, 1, true],
  );
}

process.stdout.write("\nthe sync rides the machine list, and nothing else\n");
{

  const daemon = stripComments(srcFile("daemon.ts"));
  check(
    "the daemon is sent { links } unread, with the control plane's policy beside them only when it answered one, and its own name",
    [
      /const body = \{ links, \.\.\.\(policy \?\? \{\}\), \.\.\.\(name === null \? \{\} : \{ self: \{ name \} \}\) \};/.test(daemon),
      /request\("\/peers\/links", \{ method: "PUT", body: JSON\.stringify\(body\) \}\)/.test(daemon),
    ],
    [true, true],
  );
  const cp = stripComments(srcFile("cp.ts"));
  check(
    "and the one control-plane route is the contract's",
    /`\/v1\/machines\/\$\{encodeURIComponent\(id\)\}\/links`, \{\s*method: "POST",/.test(cp),
    true,
  );
}
