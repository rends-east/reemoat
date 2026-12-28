// Before the first paint, so a dark page never flashes light. A classic script because a module runs too late,
// and a file because the CSP refuses an inline one. theme.ts owns every later change; webcheck holds the two to one key.
(function () {
  var chosen = null;
  try {
    chosen = window.localStorage.getItem("reemoat.theme");
  } catch (e) {
    // Storage refused: light, as before any choice.
  }
  var theme = chosen === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", theme);
  var scheme = document.querySelector('meta[name="color-scheme"]');
  if (scheme) scheme.setAttribute("content", theme);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", theme === "dark" ? "#16191d" : "#f2f2f2");
})();
// How this device draws the team page (team/account/look.ts writes it); the tokens read these attributes.
(function () {
  try {
    var look = JSON.parse(window.localStorage.getItem("reemoat.team.look")) || {};
    var keys = { text: "14", read: "same", lines: "default", width: "standard", density: "default", mono: "system", contrast: "system" };
    for (var key in keys) {
      if (typeof look[key] === "string" && /^[a-z0-9]+$/.test(look[key]) && look[key] !== keys[key]) document.documentElement.setAttribute("data-" + key, look[key]);
    }
  } catch (e) {
    // Storage refused or not what the page writes: the page as it comes.
  }
})();
