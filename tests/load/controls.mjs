import { createRequire } from "node:module";

const require = createRequire(
  new URL("../../apps/admin-web/package.json", import.meta.url)
);
const { io } = require("socket.io-client");

const serverUrl = process.env.SERVER_URL ?? "http://localhost:3000";
const participantCount = Number(process.env.PARTICIPANTS ?? 300);
const eventId = process.env.EVENT_ID ?? "launch-2026";
const timeoutMs = Number(process.env.TEST_TIMEOUT_MS ?? 30_000);

function connectSocket() {
  return new Promise((resolve, reject) => {
    const socket = io(serverUrl, {
      transports: ["websocket"],
      timeout: 5_000,
      reconnection: false,
    });
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", reject);
  });
}

function join(socket, participantId, seatCode) {
  return new Promise((resolve, reject) => {
    socket.emit(
      "session:join",
      { eventId, participantId, seatCode },
      (result) =>
        result.ok
          ? resolve()
          : reject(new Error(result.message ?? "session join failed"))
    );
  });
}

function issue(admin, type, color) {
  return new Promise((resolve, reject) => {
    admin.emit(
      "admin:command",
      { eventId, type, color, leadTimeMs: 1_000 },
      (result) => {
      if (result.ok && result.command) resolve(result.command);
      else reject(new Error(result.message ?? "command failed"));
      }
    );
  });
}

async function issueAndWait(admin, type, color) {
  let expectedCommandId = null;
  const completion = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      admin.off("command:progress", onProgress);
      reject(new Error(`Timed out waiting for ${type}`));
    }, timeoutMs);

    function onProgress(progress) {
      if (
        (expectedCommandId && progress.commandId !== expectedCommandId) ||
        progress.type !== type ||
        progress.completionRate !== 100
      ) {
        return;
      }
      clearTimeout(timer);
      admin.off("command:progress", onProgress);
      resolve(progress);
    }
    admin.on("command:progress", onProgress);
  });

  const command = await issue(admin, type, color);
  expectedCommandId = command.commandId;
  return completion;
}

const admin = await connectSocket();
admin.emit("admin:subscribe", { eventId });

const participants = await Promise.all(
  Array.from({ length: participantCount }, async (_, index) => {
    const socket = await connectSocket();
    const participantId = `control-participant-${index + 1}`;
    await join(
      socket,
      participantId,
      `${String.fromCharCode(65 + Math.floor(index / 20))}${String(
        (index % 20) + 1
      ).padStart(2, "0")}`
    );
    socket.on("control:command", (command) => {
      const deterministicJitterMs = index % 21;
      const delay = Math.max(0, command.executeAt - Date.now() + deterministicJitterMs);
      setTimeout(() => {
        const actualExecutedAt = Date.now();
        socket.emit("command:ack", {
          commandId: command.commandId,
          participantId,
          actualExecutedAt,
          estimatedServerExecutedAt: actualExecutedAt,
          latenessMs: actualExecutedAt - command.executeAt,
        });
      }, delay);
    });
    return socket;
  })
);

const commands = [];
commands.push(await issueAndWait(admin, "LIGHT_ON"));
commands.push(await issueAndWait(admin, "SET_COLOR", "#4F7CFF"));
commands.push(await issueAndWait(admin, "LIGHT_OFF"));

for (const progress of commands) {
  if (
    progress.targetCount !== participantCount ||
    progress.ackedCount !== participantCount ||
    progress.pendingCount !== 0
  ) {
    throw new Error(`Unexpected progress: ${JSON.stringify(progress)}`);
  }
  if ((progress.p95LatenessMs ?? Infinity) > 35) {
    throw new Error(`p95 lateness exceeded target: ${progress.p95LatenessMs}ms`);
  }
}

participants.forEach((socket) => socket.disconnect());
admin.disconnect();

console.log(
  JSON.stringify(
    {
      ok: true,
      participantCount,
      commands: commands.map((command) => ({
        type: command.type,
        color: command.color,
        ackedCount: command.ackedCount,
        completionRate: command.completionRate,
        p50LatenessMs: command.p50LatenessMs,
        p95LatenessMs: command.p95LatenessMs,
        p99LatenessMs: command.p99LatenessMs,
      })),
    },
    null,
    2
  )
);
