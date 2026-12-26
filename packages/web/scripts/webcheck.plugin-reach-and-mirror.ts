import { check } from "./webcheck.env.js";

process.stdout.write("\nthe one mirror whose other half is in a different repository\n");

{
  const { offersSettings } = await import("../src/plugins.js");
  // Superseded gate kept because offersSettings is still exported; its "anywhere" rule is the inverse of install.ts's "every" (Q3.468, Q7.108).
  const row = (id: string, settings: boolean, enabled = true): never =>
    ({ id, enabled, contributes: { screen: null, settings, actions: [], hooks: [] } }) as never;
  check("no rows, no pane", offersSettings([], "autotitle"), false);
  check("a plugin that declares none", offersSettings([row("autotitle", false)], "autotitle"), false);
  check("one that does", offersSettings([row("autotitle", true)], "autotitle"), true);
  check("another plugin's pane is not this one's", offersSettings([row("board", true)], "autotitle"), false);
  check(
    "one machine out of two is enough",
    offersSettings([row("autotitle", false), row("autotitle", true)], "autotitle"),
    true,
  );
  check("and being switched off changes nothing", offersSettings([row("autotitle", true, false)], "autotitle"), true);
}

process.stdout.write("\nfinding a plugin in the market, and what the headings are for\n");
{
  {
    const { PLUGIN_SCOPE_TEXT, PLUGIN_SCOPE_TEXT_MAX } = await import("../src/wire.js");
    // Pinned to the daemon's list rather than this package's mirror of it.
    const { PLUGIN_SCOPES } = await import("../../../src/plugins/protocol.js");
    check("every scope has a line", Object.keys(PLUGIN_SCOPE_TEXT).sort(), [...PLUGIN_SCOPES].sort());
    check("and none of them is blank", Object.values(PLUGIN_SCOPE_TEXT).filter((one) => one.trim().length === 0), []);
    check(
      "a permission is a line, not a paragraph",
      Object.entries(PLUGIN_SCOPE_TEXT)
        .filter(([, line]) => line.length > PLUGIN_SCOPE_TEXT_MAX)
        .map(([scope, line]) => `${scope}: ${line.length}`),
      [],
    );
    check("the one that spends money still says so", /you|your/.test(PLUGIN_SCOPE_TEXT.model), true);
    check(
      "and the one that answers permissions still says that",
      /answer/.test(PLUGIN_SCOPE_TEXT["sessions.write"]),
      true,
    );
  }
  {
    // The subset direction is load-bearing: a settings type that is not a screen type renders as nothing in PluginView.
    const { PLUGIN_SETTINGS_BLOCK_TYPES, PLUGIN_SETTINGS_FIELD_KINDS } = await import("../src/wire.js");
    const { PLUGIN_BLOCK_TYPES, PLUGIN_SETTINGS_BLOCK_TYPES: daemonBlocks, PLUGIN_SETTINGS_FIELD_KINDS: daemonKinds } =
      await import("../../../src/plugins/protocol.js");
    check("a settings pane draws a subset of what a screen draws", PLUGIN_SETTINGS_BLOCK_TYPES.filter((one) => !PLUGIN_BLOCK_TYPES.some((two) => two === one)), []);
    check("the block mirror agrees with the daemon", [...PLUGIN_SETTINGS_BLOCK_TYPES], [...daemonBlocks]);
    check("and so does the field mirror", [...PLUGIN_SETTINGS_FIELD_KINDS], [...daemonKinds]);
    check("and there are three of them", [...PLUGIN_SETTINGS_FIELD_KINDS].sort(), ["select", "text", "toggle"]);
  }

}

process.stdout.write("\nwhich routes are pop-ups, asked from both directions\n");
{
  const { isOverlayPath } = await import("../src/ui/overlay.js");

  // Whole-segment matching, so a future `/pinned` is not mistaken for a plugin
  // screen — the same rule `/settingsomething` already had.
  check("a path that merely starts with the same letters is not one", isOverlayPath("/pinned"), false);
  check("nor is a plugin id at the root", isOverlayPath("/board"), false);
}
