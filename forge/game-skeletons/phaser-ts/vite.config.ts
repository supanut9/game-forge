import { defineConfig } from "vite";
import { forgeDevPanel } from "@supanut9/game-forge-kit/devpanel/vite";
import gameConfig from "./game.config.json";

export default defineConfig({
  base: "./", // relative asset paths so the build runs from any folder (itch.io, file previews)
  plugins: [forgeDevPanel()], // POST /__forge/save and /__forge/feedback for the dev panel
  server: { port: gameConfig.web.port },
  preview: { port: gameConfig.web.port },
  build: { target: "es2022", chunkSizeWarningLimit: 2000 },
});
