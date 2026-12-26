import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { defineConfig } from "vite";

const teamUrl = process.env["REEMOAT_TEAM_DEV_URL"];
const identityUrl = process.env["REEMOAT_IDENTITY_DEV_URL"] ?? "http://127.0.0.1:7888";

// The package's page. The gate is a separate build, so the identity server's image cannot carry this one.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    proxy: {
      "/v1": { target: identityUrl, changeOrigin: false },
      // Anchored so the proxy never takes /team.html with it.
      ...(teamUrl ? { "^/team/(?!git/setup)": { target: teamUrl, changeOrigin: false, ws: true } } : {}),
      // Host left alone so the installer the control plane serves names the address this page shows.
      "/install.sh": { target: identityUrl, changeOrigin: false },
    },
  },
  build: {
    outDir: "dist-team",
    target: "es2022",
    sourcemap: "hidden",
    rollupOptions: { input: resolve(import.meta.dirname, "team.html") },
  },
});
