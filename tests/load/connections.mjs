import { createRequire } from "node:module";

const require = createRequire(
  new URL("../../apps/admin-web/package.json", import.meta.url)
);
const { io } = require("socket.io-client");

const serverUrl = process.env.SERVER_URL ?? "http://localhost:3000";
const participantCount = Number(process.env.PARTICIPANTS ?? 300);
const eventId = "launch-2026";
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

function join(socket, index, participantId) {
  return new Promise((resolve, reject) => {
    socket.emit(
      "session:join",
      {
        eventId,
        participantId,
        seatCode: `${String.fromCharCode(65 + Math.floor(index / 20))}${String(
          (index % 20) + 1
        ).padStart(2, "0")}`,
      },
      (result) => {
        if (result.ok) resolve();
        else reject(new Error(result.message ?? "session join failed"));
      }
    );
  });
}

function waitForSnapshot(admin, predicate, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      admin.off("event:snapshot", onSnapshot);
      reject(new Error(`Timed out waiting for ${label}`));
    }, timeoutMs);

    function onSnapshot(snapshot) {
      if (!predicate(snapshot)) return;
      clearTimeout(timer);
      admin.off("event:snapshot", onSnapshot);
      resolve(snapshot);
    }

    admin.on("event:snapshot", onSnapshot);
    admin.emit("admin:subscribe", { eventId });
  });
}

const startedAt = Date.now();
const admin = await connectSocket();
admin.emit("admin:subscribe", { eventId });

const participants = await Promise.all(
  Array.from({ length: participantCount }, async (_, index) => {
    const socket = await connectSocket();
    const participantId = `load-participant-${index + 1}`;
    await join(socket, index, participantId);
    socket.emit("client:heartbeat", {
      participantId,
      clientTime: Date.now(),
      visibility: "visible",
    });
    return { socket, participantId, index };
  })
);

const heartbeat = setInterval(() => {
  for (const participant of participants) {
    if (!participant.socket.connected) continue;
    participant.socket.emit("client:heartbeat", {
      participantId: participant.participantId,
      clientTime: Date.now(),
      visibility: "visible",
    });
  }
}, 5_000);

const fullSnapshot = await waitForSnapshot(
  admin,
  (snapshot) =>
    snapshot.online === participantCount &&
    snapshot.stale === 0 &&
    snapshot.offline === 0,
  `${participantCount} online participants`
);

const reconnectTargets = participants.slice(0, Math.min(10, participantCount));
for (const participant of reconnectTargets) {
  participant.socket.disconnect();
}

await waitForSnapshot(
  admin,
  (snapshot) => snapshot.stale === reconnectTargets.length,
  "disconnected sessions to enter stale state"
);

await Promise.all(
  reconnectTargets.map(async (participant) => {
    participant.socket = await connectSocket();
    await join(participant.socket, participant.index, participant.participantId);
    participant.socket.emit("client:heartbeat", {
      participantId: participant.participantId,
      clientTime: Date.now(),
      visibility: "visible",
    });
  })
);

const recoveredSnapshot = await waitForSnapshot(
  admin,
  (snapshot) =>
    snapshot.online === participantCount &&
    snapshot.stale === 0 &&
    snapshot.totalParticipants === participantCount,
  "reconnected sessions to recover"
);

clearInterval(heartbeat);
participants.forEach(({ socket }) => socket.disconnect());
admin.disconnect();

console.log(
  JSON.stringify(
    {
      ok: true,
      participantCount,
      connectDurationMs: fullSnapshot.serverTime - startedAt,
      recovered: reconnectTargets.length,
      final: {
        online: recoveredSnapshot.online,
        stale: recoveredSnapshot.stale,
        offline: recoveredSnapshot.offline,
        totalParticipants: recoveredSnapshot.totalParticipants,
      },
    },
    null,
    2
  )
);
