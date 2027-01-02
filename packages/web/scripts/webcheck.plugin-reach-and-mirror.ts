import { check } from "./webcheck.env.js";

process.stdout.write("\nfinding a plugin in the market, and what the headings are for\n");
{
  {
    const { PLUGIN_SCOPE_TEXT } = await import("../src/wire.js");
    const { PLUGIN_SCOPES } = await import("../../../src/plugins/protocol.js");
    check("every scope has a line", Object.keys(PLUGIN_SCOPE_TEXT).sort(), [...PLUGIN_SCOPES].sort());
    check("and none of them is blank", Object.values(PLUGIN_SCOPE_TEXT).filter((one) => one.trim().length === 0), []);
    check("the one that spends money still says so", /you|your/.test(PLUGIN_SCOPE_TEXT.model), true);
    check(
      "and the one that answers permissions still says that",
      /answer/.test(PLUGIN_SCOPE_TEXT["sessions.write"]),
      true,
    );
  }
  {
    const { PLUGIN_SETTINGS_BLOCK_TYPES, PLUGIN_SETTINGS_FIELD_KINDS } = await import("../src/wire.js");
    const { PLUGIN_BLOCK_TYPES, PLUGIN_SETTINGS_BLOCK_TYPES: daemonBlocks, PLUGIN_SETTINGS_FIELD_KINDS: daemonKinds } =
      await import("../../../src/plugins/protocol.js");
    check("a settings pane draws a subset of what a screen draws", PLUGIN_SETTINGS_BLOCK_TYPES.filter((one) => !PLUGIN_BLOCK_TYPES.some((two) => two === one)), []);
    check("the block mirror agrees with the daemon", [...PLUGIN_SETTINGS_BLOCK_TYPES], [...daemonBlocks]);
    check("and so does the field mirror", [...PLUGIN_SETTINGS_FIELD_KINDS], [...daemonKinds]);
    check("and there are three of them", [...PLUGIN_SETTINGS_FIELD_KINDS].sort(), ["select", "text", "toggle"]);
  }

}
