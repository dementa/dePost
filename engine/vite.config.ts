import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { panelApi } from "./panel/server";

// Control panel: `npm run panel` → http://localhost:5173
export default defineConfig({
  root: "panel",
  publicDir: "../public", // serves songs/<slug>/song.json + audio to the live preview
  plugins: [react(), panelApi()],
  server: { host: "localhost", port: 5173, watch: { ignored: ["**/out/**", "**/.cache/**", "**/songs/**", "**/public/brand/**"] } },
});
