import { createRequire } from "node:module";

const require = createRequire(
  new URL("../../apps/twin-web/package.json", import.meta.url)
);
const { io } = require("socket.io-client");

const serverUrl = process.env.SERVER_URL ?? "http://localhost:3000";
const eventId = process.env.EVENT_ID ?? "launch-2026";
const participantCount = Number(process.env.PARTICIPANTS ?? 300);
const timeoutMs = Number(process.env.TEST_TIMEOUT_MS ?? 30_000);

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

function waitForTwin(twin, predicate, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      twin.off("twin:snapshot", onSnapshot);
      reject(new Error(`Timed out waiting for ${label}`));
    }, timeoutMs);
    function onSnapshot(snapshot) {
      if (!predicate(snapshot)) return;
      clearTimeout(timer);
      twin.off("twin:snapshot", onSnapshot);
      resolve(snapshot);
    }
    twin.on("twin:snapshot", onSnapshot);
    twin.emit("twin:subscribe", { eventId });
  });
}

const twin = await connect();
const admin = await connect();
admin.emit("admin:subscribe", { eventId });
twin.emit("twin:subscribe", { eventId });

const participants = await Promise.all(
  Array.from({ length: participantCount }, async (_, index) => {
    const socket = await connect();
    const participantId = `twin-participant-${index + 1}`;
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

const connectedSnapshot = await waitForTwin(
  twin,
  (snapshot) =>
    snapshot.online === participantCount &&
    snapshot.seatLayout.seatCodes.length === 300,
  "300 connected seats"
);

const command = await new Promise((resolve, reject) => {
  admin.emit(
    "admin:command",
    { eventId, type: "SET_COLOR", color: "#39E58C", leadTimeMs: 500 },
    (result) =>
      result.ok && result.command
        ? resolve(result.command)
        : reject(new Error(result.message ?? "command failed"))
  );
});

const commandSnapshot = await waitForTwin(
  twin,
  (snapshot) =>
    snapshot.controlState.commandId === command.commandId &&
    snapshot.controlState.color === "#39E58C",
  "mirrored control state"
);

participants.forEach((socket) => socket.disconnect());
admin.disconnect();
twin.disconnect();

console.log(
  JSON.stringify(
    {
      ok: true,
      seats: connectedSnapshot.seatLayout.seatCodes.length,
      online: connectedSnapshot.online,
      color: commandSnapshot.controlState.color,
      executeAt: commandSnapshot.controlState.executeAt,
    },
    null,
    2
  )
);
