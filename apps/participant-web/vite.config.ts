import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: process.env.PUBLIC_DEPLOY_MODE === "single-origin" ? "/join/" : "/",
  plugins: [react()],
  server: { host: "0.0.0.0" },
});
