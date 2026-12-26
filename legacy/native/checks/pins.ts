// Taken out of scripts/pincheck.ts, and run nowhere: it uses that script's `check`, `read` and `capture`.

// The native shell's two version fields are not release sites; nativecheck asserts them, and this fails if it stops.
const nativecheckSrc = read("scripts/nativecheck.ts");
check(
  "the native shell's two version fields are still asserted where nativecheck asserts them",
  [
    nativecheckSrc.includes("tauri.conf.json's version is a path rather than a literal"),
    nativecheckSrc.includes("and it is the inert one"),
  ],
  [true, true],
);
process.stdout.write("  note  the native shell's version fields are checked by nativecheck; neither is a release site\n");


// build-daemon.mjs states the rule beside the code that depends on it; this fails if that pointer is reworded away.
check(
  "and the staging script still says where that rule lives",
  /`pincheck` holds the two declarations/.test(read("packages/native/scripts/build-daemon.mjs")),
  true,
);

process.stdout.write("\nthe Node the native shell ships, against the floor this repository sets\n");

// The staged Node is the one the shipped daemon runs, and node:sqlite needs 24, so engines.node is a hard floor here. Major only.
const stageSrc = read("packages/native/scripts/build-daemon.mjs");
const stagedNode = capture(stageSrc, /const NODE_VERSION = "v(\d+)\.\d+\.\d+";/);
check("the staging script pins a Node version", stagedNode !== null, true);
const enginesFloor = capture(read("package.json"), /"node":\s*">=(\d+)"/);
check("and package.json states a floor", enginesFloor !== null, true);
check(
  "and the runtime that ships is not below it",
  stagedNode !== null && enginesFloor !== null && Number(stagedNode) >= Number(enginesFloor),
  true,
);
// An even major is LTS: the runtime inside a shipped app cannot be updated by its user.
check("and it is an LTS line", stagedNode !== null && Number(stagedNode) % 2 === 0, true);
