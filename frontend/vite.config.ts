/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development the API is proxied, so the browser talks to one origin like it does behind nginx or Vercel.
export default defineConfig({
  cacheDir: process.env.VITE_CACHE_DIR || "node_modules/.vite",
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": { target: process.env.VITE_DEV_API ?? "http://localhost:8080", changeOrigin: true },
    },
  },
  test: {
    // jsdom tests need no process isolation, and forked workers were slow to start on Windows
    pool: "threads",
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
  },
});
