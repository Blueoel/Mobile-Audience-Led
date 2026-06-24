import { spawn } from "node:child_process";

const node = process.execPath;
const child = spawn(node, ["apps/server/dist/index.js"], {
  stdio: "inherit",
  env: {
    ...process.env,
    NODE_ENV: process.env.NODE_ENV ?? "production",
    SERVE_STATIC_APPS: process.env.SERVE_STATIC_APPS ?? "true",
  },
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
