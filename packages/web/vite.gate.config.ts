import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    outDir: "dist-gate",
    target: "es2022",
    sourcemap: "hidden",
    rollupOptions: { input: resolve(import.meta.dirname, "gate.html") },
  },
});
