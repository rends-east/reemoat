import { readFileSync } from "node:fs";
import { check, report } from "./webcheck.env.js";

process.stdout.write("\nthe gate's two entry points and a pasted link\n");

{
  // gate.html copies team.html's head by design, with no templating step; titles are excluded since each names itself.
  const headTags = (file: string): string[] => {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    const head = /<head>([\s\S]*?)<\/head>/.exec(text)?.[1] ?? "";
    // Comments out first: both files carry long ones and only one carries the
    // note about being a copy.
    const bare = head.replace(/<!--[\s\S]*?-->/g, "");
    return [...bare.matchAll(/<(?:meta|link)\b[^>]*>/g)]
      .map((m) => (m[0] ?? "").replace(/\s+/g, " ").trim())
      .sort();
  };
  const app = headTags("team.html");
  const gate = headTags("gate.html");
  report("both entry points were read", app.length > 0 && gate.length > 0, `${String(app.length)} tags each side`);
  check("the gate's head is the app's head", gate, app);
  // Different entry scripts, or a byte copy of team.html passes and boots the whole app on the gate.
  const entry = (file: string): string => {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    return /<script type="module" src="([^"]+)"/.exec(text)?.[1] ?? "";
  };
  check("and they load different entry points", entry("team.html") !== entry("gate.html"), true);
  check("the gate loads the gate's", entry("gate.html"), "/src/gate-main.tsx");
}

{
  const { isGateToken, readGateToken, readPastedGateToken } = await import("../src/gate.js");

  // et_ is what user_email_tokens mints and pr_ a pending registration: the two prefixes isGateToken admits.
  const TOKEN = "et_abcdefghijklmnopqrstuvwxyz012345";
  const PENDING = "pr_abcdefghijklmnopqrstuvwxyz012345";

  check("the fixture is a token at all", [isGateToken(TOKEN), isGateToken(PENDING)], [true, true]);

  check("a whole link", readPastedGateToken(`https://cp.example/reset#t=${TOKEN}`), TOKEN);
  check("with a port and a path that is not ours", readPastedGateToken(`http://localhost:7888/verify#t=${TOKEN}`), TOKEN);
  check("a bare fragment, which is what selecting half a link gives", readPastedGateToken(`#t=${TOKEN}`), TOKEN);
  check("the fragment without its hash", readPastedGateToken(`t=${TOKEN}`), TOKEN);
  check("the code on its own, which is what a mail client that ate the link leaves", readPastedGateToken(TOKEN), TOKEN);
  check("a registration token too", readPastedGateToken(PENDING), PENDING);
  check("surrounded by whitespace", readPastedGateToken(`  ${TOKEN}\n`), TOKEN);
  check("and a link with whitespace", readPastedGateToken(`\n https://cp.example/confirm#t=${TOKEN} `), TOKEN);

  check("nothing at all", readPastedGateToken(""), null);
  check("whitespace only", readPastedGateToken("   \n "), null);
  check("a link with no fragment", readPastedGateToken("https://cp.example/reset"), null);
  check("a link whose fragment carries something else", readPastedGateToken("https://cp.example/reset#hello"), null);
  check("a fragment with the wrong parameter", readPastedGateToken(`#token=${TOKEN}`), null);
  check("a truncated token", readPastedGateToken("et_abc"), null);
  check("a token with the wrong prefix", readPastedGateToken("rs_abcdefghijklmnopqrstuvwxyz012345"), null);
  check("a sentence", readPastedGateToken("here is the link from my email"), null);
  // rs_ is a live bearer credential: refused by shape so it never leaves the page.
  check("and a credential, which must never be sent anywhere", readPastedGateToken("rs_0123456789abcdef0123456789abcdef"), null);

  check("the fragment reader still refuses what it always did", readGateToken("#t=nope"), null);
  check("and the pasted reader agrees with it on a real one", readPastedGateToken(`#t=${TOKEN}`), readGateToken(`#t=${TOKEN}`));
}

{
  const { parseGateRoute } = await import("../src/gate.js");

  for (const screen of ["register", "confirm", "forgot", "reset", "verify"]) {
    check(`/${screen} draws its gate screen`, parseGateRoute(`/${screen}`), { name: "gate", screen });
  }
  for (const doc of ["terms", "acceptable-use", "privacy"]) {
    check(`/${doc} draws the document`, parseGateRoute(`/${doc}`), { name: "legal", doc });
  }
  // The fallback is the home card, never not-found.
  check("and so is anything else", parseGateRoute("/"), { name: "home" });
  check("including an address belonging to the app", parseGateRoute("/settings"), { name: "home" });
  check("and one that names nothing", parseGateRoute("/nope"), { name: "home" });

  check("a trailing slash changes nothing", parseGateRoute("/reset/"), { name: "gate", screen: "reset" });
  check("nor does a doubled leading one", parseGateRoute("//reset"), { name: "gate", screen: "reset" });

  // Nothing decodes: a bare decodeURIComponent over a lone % throws URIError during module evaluation.
  check("a lone percent does not throw", parseGateRoute("/%"), { name: "home" });
  check("nor does an incomplete escape", parseGateRoute("/re%zzset"), { name: "home" });
}
