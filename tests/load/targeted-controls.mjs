import { createRequire } from "node:module";

const require = createRequire(
  new URL("../../apps/admin-web/package.json", import.meta.url)
);
const { io } = require("socket.io-client");

const serverUrl = process.env.SERVER_URL ?? "http://localhost:3000";
const eventId = process.env.EVENT_ID ?? "launch-2026";
const participantCount = 300;
const timeoutMs = 20_000;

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

function waitForProgress(admin, type, targetCount) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("targeted command timeout")),
      timeoutMs
    );
    function listener(progress) {
      if (
        progress.type !== type ||
        progress.targetCount !== targetCount ||
        progress.completionRate !== 100
      ) {
        return;
      }
      clearTimeout(timer);
      admin.off("command:progress", listener);
      resolve(progress);
    }
    admin.on("command:progress", listener);
  });
}

const admin = await connect();
const twin = await connect();
admin.emit("admin:subscribe", { eventId });
twin.emit("twin:subscribe", { eventId });
let receivedCommands = 0;

const participants = await Promise.all(
  Array.from({ length: participantCount }, async (_, index) => {
    const socket = await connect();
    const participantId = `target-participant-${index + 1}`;
    const row = String.fromCharCode(65 + Math.floor(index / 20));
    const column = String((index % 20) + 1).padStart(2, "0");
    await new Promise((resolve, reject) => {
      socket.emit(
        "session:join",
        { eventId, participantId, seatCode: `${row}${column}` },
        (result) =>
          result.ok
            ? resolve()
            : reject(new Error(result.message ?? "join failed"))
      );
    });
    socket.on("control:command", (command) => {
      receivedCommands += 1;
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

const completion = waitForProgress(admin, "SET_COLOR", 20);
const twinMirroring = new Promise((resolve, reject) => {
  const timer = setTimeout(
    () => reject(new Error("twin target mirror timeout")),
    timeoutMs
  );
  function listener(snapshot) {
    const colored = snapshot.seatStates.filter(
      (state) => state.color === "#FF3D71" && state.mode === "SOLID"
    );
    if (colored.length !== 20) return;
    clearTimeout(timer);
    twin.off("twin:snapshot", listener);
    resolve(colored);
  }
  twin.on("twin:snapshot", listener);
});
await new Promise((resolve, reject) => {
  admin.emit(
    "admin:command",
    {
      eventId,
      type: "SET_COLOR",
      color: "#FF3D71",
      leadTimeMs: 500,
      target: { type: "ROW", row: 0 },
    },
    (result) =>
      result.ok
        ? resolve()
        : reject(new Error(result.message ?? "command failed"))
  );
});
const progress = await completion;
const mirroredSeats = await twinMirroring;

if (receivedCommands !== 20) {
  throw new Error(`Expected 20 recipients, got ${receivedCommands}`);
}

participants.forEach((socket) => socket.disconnect());
admin.disconnect();
twin.disconnect();

console.log(
  JSON.stringify(
    {
      ok: true,
      connected: participantCount,
      target: "A row",
      targetSeats: 20,
      receivedCommands,
      ackedCount: progress.ackedCount,
      completionRate: progress.completionRate,
      twinMirroredSeats: mirroredSeats.length,
    },
    null,
    2
  )
);
