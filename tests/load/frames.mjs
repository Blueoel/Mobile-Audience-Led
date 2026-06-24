import { createRequire } from "node:module";

const require = createRequire(
  new URL("../../apps/admin-web/package.json", import.meta.url)
);
const { io } = require("socket.io-client");

const serverUrl = process.env.SERVER_URL ?? "http://localhost:3000";
const eventId = process.env.EVENT_ID ?? "launch-2026";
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
const receivedColors = new Map();
let twinFrame = null;
twin.on("control:command", (command) => {
  if (command.type === "FRAME") twinFrame = command;
});

const participants = await Promise.all(
  Array.from({ length: 300 }, async (_, index) => {
    const socket = await connect();
    const participantId = `frame-participant-${index + 1}`;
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
      receivedColors.set(seatCode, command.color);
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

const seatColors = Object.fromEntries(
  Array.from({ length: 300 }, (_, index) => {
    const row = String.fromCharCode(65 + Math.floor(index / 20));
    const column = String((index % 20) + 1).padStart(2, "0");
    return [`${row}${column}`, index % 3 === 0 ? "#4F7CFF" : "#000000"];
  })
);

const completion = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("frame timeout")), timeoutMs);
  function listener(progress) {
    if (progress.type !== "FRAME" || progress.completionRate !== 100) return;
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
      type: "FRAME",
      leadTimeMs: 500,
      target: { type: "ALL" },
      seatColors,
    },
    (result) =>
      result.ok && result.command
        ? resolve(result.command)
        : reject(new Error(result.message ?? "frame failed"))
  );
});
const progress = await completion;

if (
  receivedColors.size !== 300 ||
  receivedColors.get("A01") !== "#4F7CFF" ||
  receivedColors.get("A02") !== "#000000" ||
  !twinFrame ||
  Object.keys(twinFrame.seatColors).length !== 300
) {
  throw new Error(
    JSON.stringify({
      received: receivedColors.size,
      a01: receivedColors.get("A01"),
      a02: receivedColors.get("A02"),
      twinReceived: Boolean(twinFrame),
      twinColors: twinFrame ? Object.keys(twinFrame.seatColors ?? {}).length : 0,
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
      participants: receivedColors.size,
      blueSeats: [...receivedColors.values()].filter(
        (color) => color === "#4F7CFF"
      ).length,
      ackedCount: progress.ackedCount,
      completionRate: progress.completionRate,
      twinColors: Object.keys(twinFrame.seatColors).length,
    },
    null,
    2
  )
);
