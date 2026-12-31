(function () {
  var chosen = null;
  try {
    chosen = window.localStorage.getItem("reemoat.theme");
  } catch (e) {}
  var theme = chosen === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", theme);
  var scheme = document.querySelector('meta[name="color-scheme"]');
  if (scheme) scheme.setAttribute("content", theme);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", theme === "dark" ? "#16191d" : "#f2f2f2");
})();
(function () {
  try {
    var look = JSON.parse(window.localStorage.getItem("reemoat.team.look")) || {};
    var keys = { text: "14", read: "same", lines: "default", width: "standard", density: "default", mono: "system", contrast: "system" };
    for (var key in keys) {
      if (typeof look[key] === "string" && /^[a-z0-9]+$/.test(look[key]) && look[key] !== keys[key]) document.documentElement.setAttribute("data-" + key, look[key]);
    }
  } catch (e) {}
})();
