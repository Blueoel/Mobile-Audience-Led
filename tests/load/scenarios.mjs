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

const admin = await connect();
admin.emit("admin:subscribe", { eventId });
let receivedCommands = 0;
const receivedTypes = new Map();

const participants = await Promise.all(
  Array.from({ length: participantCount }, async (_, index) => {
    const socket = await connect();
    const participantId = `scenario-participant-${index + 1}`;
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
      receivedCommands += 1;
      receivedTypes.set(
        command.type,
        (receivedTypes.get(command.type) ?? 0) + 1
      );
      setTimeout(() => {
        const actualExecutedAt = Date.now();
        socket.emit("command:ack", {
          commandId: command.commandId,
          participantId,
          actualExecutedAt,
          estimatedServerExecutedAt: actualExecutedAt,
          latenessMs: actualExecutedAt - command.executeAt,
        });
      }, Math.max(0, command.executeAt - Date.now()));
    });
    return socket;
  })
);

const scenario = await new Promise((resolve, reject) => {
  admin.emit(
    "admin:scenario:save",
    {
      eventId,
      scenario: {
        name: `load scenario ${Date.now()}`,
        steps: [
          {
            id: "load-1",
            label: "on",
            offsetMs: 0,
            command: {
              type: "SET_COLOR",
              color: "#FFFFFF",
              target: { type: "ALL" },
            },
          },
          {
            id: "load-2",
            label: "wave",
            offsetMs: 1_000,
            command: {
              type: "WAVE",
              color: "#4F7CFF",
              target: { type: "ALL" },
              wave: { pattern: "LEFT_TO_RIGHT", durationMs: 300 },
            },
          },
          {
            id: "load-3",
            label: "color",
            offsetMs: 2_000,
            command: {
              type: "SET_COLOR",
              color: "#39E58C",
              target: { type: "ALL" },
            },
          },
          {
            id: "load-4",
            label: "off",
            offsetMs: 3_000,
            command: { type: "LIGHT_OFF", target: { type: "ALL" } },
          },
        ],
      },
    },
    (result) =>
      result.ok && result.scenario
        ? resolve(result.scenario)
        : reject(new Error(result.message ?? "scenario save failed"))
  );
});

const completion = new Promise((resolve, reject) => {
  const timer = setTimeout(
    () => reject(new Error("scenario completion timeout")),
    timeoutMs
  );
  admin.on("scenario:run:update", (run) => {
    if (run.scenarioId !== scenario.id || run.status !== "COMPLETED") return;
    clearTimeout(timer);
    resolve(run);
  });
});

await new Promise((resolve, reject) => {
  admin.emit(
    "admin:scenario:run",
    { eventId, scenarioId: scenario.id, startDelayMs: 1_000 },
    (result) =>
      result.ok ? resolve() : reject(new Error(result.message ?? "run failed"))
  );
});
const run = await completion;

if (
  receivedCommands !== participantCount * 4 ||
  receivedTypes.get("SET_COLOR") !== participantCount * 2 ||
  receivedTypes.get("WAVE") !== participantCount ||
  receivedTypes.get("LIGHT_OFF") !== participantCount
) {
  throw new Error(
    JSON.stringify({
      receivedCommands,
      expected: participantCount * 4,
      receivedTypes: Object.fromEntries(receivedTypes),
    })
  );
}

participants.forEach((socket) => socket.disconnect());
admin.disconnect();

console.log(
  JSON.stringify(
    {
      ok: true,
      scenarioId: scenario.id,
      runId: run.id,
      participants: participantCount,
      steps: run.totalSteps,
      deliveredCommands: receivedCommands,
      receivedTypes: Object.fromEntries(receivedTypes),
    },
    null,
    2
  )
);
