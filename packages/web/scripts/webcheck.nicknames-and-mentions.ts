import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

const { nicknameLine, sessionLabel } = await import("../src/ui/bits.js");
const { AGENT_IDS } = await import("../src/wire.js");

process.stdout.write("\nthe nickname is drawn under what the session is about, never instead of it\n");
{
  check("a nickname is drawn with its @", nicknameLine({ nickname: "mira" }), "@mira");
  check(
    "and an older daemon's row, which has none, draws nothing",
    [nicknameLine({}), nicknameLine({ nickname: null }), nicknameLine({ nickname: "" })],
    [null, null, null],
  );
  const row = (title: string | null, nickname?: string) =>
    ({
      snapshot: {
        title,
        agent: "claude",
        workspace: { requestedCwd: "/Users/rends/api", git: null },
        ...(nickname === undefined ? {} : { nickname }),
      },
    }) as never;
  check("a titled session is still called by its title", sessionLabel(row("fix the build", "mira")), "fix the build");
  check("and an untitled one by its folder, not its nickname", sessionLabel(row(null, "mira"), ["/Users/rends"]), "api");

  const icons = stripComments(srcFile("ui/AgentIcons.tsx"));
  // Named off AGENT_IDS, so a harness added with no mark of its own fails here rather than going unchecked.
  const glyphOf = (id: string): string => `${id.charAt(0).toUpperCase()}${id.slice(1)}Glyph`;
  const marks = AGENT_IDS.map((id) => {
    const name = glyphOf(id);
    const at = icons.indexOf(`function ${name}(`);
    const body = at === -1 ? "" : icons.slice(at, icons.indexOf("\n}\n", at));
    return /<Mark size=\{size\}[ >]/.test(body) && /<path\b/.test(body);
  });
  check("each shipped harness is its vendor's mark, filled, rather than a stroke of ours (Q3.680)", marks, AGENT_IDS.map(() => true));
  check(
    "in one colour, the text's: currentColor and no fixed fill or stroke",
    [/fill="currentColor"/.test(icons), /(?:fill|stroke)="#/.test(icons)],
    [true, false],
  );

}

process.stdout.write("\na bubble's line is measured whole\n");
{
  const { lineSpans } = await import("../src/ui/hug.js");

  check(
    "a bubble's line is measured whole, however many text nodes a link cuts it into",
    lineSpans([
      { left: 10, right: 60, top: 0, bottom: 20 },
      { left: 60, right: 100, top: 0, bottom: 20 },
      { left: 100, right: 180, top: 0, bottom: 20 },
      { left: 10, right: 90, top: 20, bottom: 40 },
    ]),
    [170, 80],
  );
}

process.stdout.write("\nwhere the `@` menu and the Nickname field are drawn\n");
{

  {
    const React = await import("react");
    // tsx compiles the kit with the classic JSX runtime, so rendering needs a global React.
    (globalThis as Record<string, unknown>)["React"] = React;
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { Field } = await import("../src/ui/kit/Field.js");
    const drawn = renderToStaticMarkup(
      React.createElement(Field, {
        label: "Nickname",
        error: "Use a letter first.",
        children: ({ id, describedBy }: { id: string; describedBy: string | undefined }) =>
          React.createElement("input", { id, "aria-describedby": describedBy }),
      }),
    );
    const labelFor = /<label [^>]*for="([^"]+)"/.exec(drawn)?.[1];
    const inputId = /<input [^>]*id="([^"]+)"/.exec(drawn)?.[1];
    const describedBy = /<input [^>]*aria-describedby="([^"]+)"/.exec(drawn)?.[1];
    const errorId = /<p id="([^"]+)" class="text-xs text-danger">Use a letter first\.<\/p>/.exec(drawn)?.[1];
    check(
      "and Field binds what that input is handed: the label to it, its description to the refusal",
      [labelFor !== undefined && labelFor === inputId, errorId !== undefined && describedBy === errorId],
      [true, true],
    );
  }

  const client = stripComments(srcFile("daemon.ts"));
  check(
    "the client names the route and the field",
    [
      /mentions\(id: SessionId\): Promise<MentionListing> \{\s*return this\.machine\.request<MentionListing>\(`\/sessions\/\$\{encodeURIComponent\(id\)\}\/mentions`\);/.test(client),
      /branch\?: string;\s*nickname\?: string;/.test(client),
    ],
    [true, true],
  );
}
