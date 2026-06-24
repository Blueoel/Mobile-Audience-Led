import { createRequire } from "node:module";

const require = createRequire(
  new URL("../../apps/admin-web/package.json", import.meta.url)
);
const { io } = require("socket.io-client");

const serverUrl = process.env.SERVER_URL ?? "http://localhost:3000";
const eventId = process.env.EVENT_ID ?? "launch-2026";
const participantCount = 300;
const timeoutMs = 30_000;

function connect() {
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

const admin = await connect();
const twin = await connect();
admin.emit("admin:subscribe", { eventId });
twin.emit("twin:subscribe", { eventId });
const executeAtBySeat = new Map();
let twinCommand = null;
twin.on("control:command", (command) => {
  if (command.type === "WAVE") twinCommand = command;
});

const participants = await Promise.all(
  Array.from({ length: participantCount }, async (_, index) => {
    const socket = await connect();
    const participantId = `wave-participant-${index + 1}`;
    const row = String.fromCharCode(65 + Math.floor(index / 20));
    const column = String((index % 20) + 1).padStart(2, "0");
    const seatCode = `${row}${column}`;
    await new Promise((resolve, reject) => {
      socket.emit(
        "session:join",
        { eventId, participantId, seatCode },
        (result) =>
          result.ok
            ? resolve()
            : reject(new Error(result.message ?? "join failed"))
      );
    });
    socket.on("control:command", (command) => {
      executeAtBySeat.set(seatCode, command.executeAt);
      const delay = Math.max(0, command.executeAt - Date.now());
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

const completion = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("wave timeout")), timeoutMs);
  function listener(progress) {
    if (progress.type !== "WAVE" || progress.completionRate !== 100) return;
    clearTimeout(timer);
    admin.off("command:progress", listener);
    resolve(progress);
  }
  admin.on("command:progress", listener);
});

const command = await new Promise((resolve, reject) => {
  admin.emit(
    "admin:command",
    {
      eventId,
      type: "WAVE",
      color: "#FFD84D",
      leadTimeMs: 500,
      target: { type: "ALL" },
      wave: {
        pattern: "LEFT_TO_RIGHT",
        durationMs: 1_000,
        centerX: 0.5,
        centerY: 0.5,
      },
    },
    (result) =>
      result.ok && result.command
        ? resolve(result.command)
        : reject(new Error(result.message ?? "wave failed"))
  );
});
const progress = await completion;

const left = executeAtBySeat.get("A01");
const right = executeAtBySeat.get("A20");
if (
  executeAtBySeat.size !== 300 ||
  right - left !== 1_000 ||
  progress.ackedCount !== 300 ||
  !twinCommand ||
  twinCommand.seatExecuteAt.A01 !== left ||
  twinCommand.seatExecuteAt.A20 !== right
) {
  throw new Error(
    JSON.stringify({
      received: executeAtBySeat.size,
      left,
      right,
      acked: progress.ackedCount,
    })
  );
}

participants.forEach((socket) => socket.disconnect());
admin.disconnect();
twin.disconnect();

console.log(
  JSON.stringify(
    {
      ok: true,
      commandId: command.commandId,
      pattern: command.wave.pattern,
      participants: executeAtBySeat.size,
      firstExecuteAt: left,
      lastExecuteAt: right,
      spreadMs: right - left,
      ackedCount: progress.ackedCount,
      p95LatenessMs: progress.p95LatenessMs,
      twinTimingMatched: true,
    },
    null,
    2
  )
);
