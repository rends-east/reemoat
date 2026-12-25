import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vite";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

// A separate build, not a second input, so the app's bundle, which the native shell compiles in, stays as it is.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  build: {
    outDir: "dist-team",
    target: "es2022",
    sourcemap: "hidden",
    rollupOptions: { input: resolve(import.meta.dirname, "team.html") },
  },
});
