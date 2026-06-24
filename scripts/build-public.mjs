import { spawnSync } from "node:child_process";

const pnpmExecPath = process.env.npm_execpath;
const pnpm = pnpmExecPath ? process.execPath : process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const pnpmBaseArgs = pnpmExecPath ? [pnpmExecPath] : [];

function run(args, env = {}) {
  const result = spawnSync(pnpm, [...pnpmBaseArgs, ...args], {
    stdio: "inherit",
    shell: !pnpmExecPath && process.platform === "win32",
    env: {
      ...process.env,
      ...env,
    },
  });
  if (result.error) {
    console.error(`[build-public] failed to run ${pnpm}:`, result.error.message);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`[build-public] command failed: pnpm ${args.join(" ")}`);
    process.exit(result.status ?? 1);
  }
}

const publicEnv = {
  NODE_ENV: "production",
  PUBLIC_DEPLOY_MODE: "single-origin",
  SERVE_STATIC_APPS: "true",
};

run(["--filter", "@mobile-led/shared-types", "build"]);
run(["--filter", "@mobile-led/admin-web", "build"], publicEnv);
run(["--filter", "@mobile-led/participant-web", "build"], publicEnv);
run(["--filter", "@mobile-led/twin-web", "build"], publicEnv);
run(["--filter", "@mobile-led/server", "build"], publicEnv);
