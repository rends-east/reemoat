import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { defineConfig } from "vite";

const teamUrl = process.env["REEMOAT_TEAM_DEV_URL"];
const identityUrl = process.env["REEMOAT_IDENTITY_DEV_URL"] ?? "http://127.0.0.1:7888";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    proxy: {
      "/v1": { target: identityUrl, changeOrigin: false },
      ...(teamUrl ? { "^/team/(?!git/setup)": { target: teamUrl, changeOrigin: false, ws: true } } : {}),
      "/install.sh": { target: identityUrl, changeOrigin: false },
    },
  },
  build: {
    outDir: "dist-team",
    target: "es2022",
    sourcemap: "hidden",
    assetsInlineLimit: (file) => (/\.(?:woff2?|ttf|otf|eot)$/i.test(file) ? false : undefined),
    rollupOptions: { input: resolve(import.meta.dirname, "team.html") },
  },
});
