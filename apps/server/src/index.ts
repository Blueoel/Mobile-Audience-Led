import "dotenv/config.js";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import express from "express";
import { Server } from "socket.io";
import {
  createSeatLayout,
  getEventStatus,
  type ClientToServerEvents,
  type CommandProgress,
  type ControlCommandRequest,
  type EventSnapshot,
  type PerformanceStatus,
  type PerformanceState,
  type ScenarioStep,
  type ServerToClientEvents,
} from "@mobile-led/shared-types";
import { ControlEngine } from "./control-engine.js";
import { createEventConfig } from "./event-config.js";
import { ScenarioEngine } from "./scenario-engine.js";
import { SeatMap } from "./seat-map.js";
import { SessionStore } from "./session-store.js";
import { createWaveTimings } from "./wave-engine.js";

const PORT = Number(process.env.PORT ?? 3000);
const HEARTBEAT_INTERVAL_MS = Number(process.env.HEARTBEAT_INTERVAL_MS ?? 10_000);
const STALE_AFTER_MS = Number(process.env.STALE_AFTER_MS ?? 25_000);
const OFFLINE_AFTER_MS = Number(process.env.OFFLINE_AFTER_MS ?? 40_000);
const SESSION_SWEEP_INTERVAL_MS = Number(
  process.env.SESSION_SWEEP_INTERVAL_MS ?? 5_000
);
const DEFAULT_COMMAND_LEAD_MS = Number(
  process.env.DEFAULT_COMMAND_LEAD_MS ?? 2_000
);
const MIN_COMMAND_LEAD_MS = Number(process.env.MIN_COMMAND_LEAD_MS ?? 300);
const MAX_COMMAND_LEAD_MS = Number(process.env.MAX_COMMAND_LEAD_MS ?? 10_000);
const SERVE_STATIC_APPS =
  (
    process.env.SERVE_STATIC_APPS ??
    (process.env.NODE_ENV === "production" ? "true" : "false")
  ).toLowerCase() === "true";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
let event = createEventConfig();
let seatLayout = createSeatLayout(
  Number(process.env.SEAT_ROWS ?? 15),
  Number(process.env.SEAT_COLUMNS ?? 20)
);
let seatMap = new SeatMap(
  seatLayout,
  process.env.SEAT_TOKEN_SECRET ?? "development-seat-token-secret"
);
const allowUnsafeSeatCode =
  (process.env.ALLOW_UNSAFE_SEAT_CODE ?? "true").toLowerCase() === "true";
const configuredOrigins = (process.env.CLIENT_ORIGINS ??
  "http://localhost:5173,http://localhost:5174,http://localhost:5175")
  .split(",")
  .map((origin) => origin.trim());

function isPrivateHost(hostname: string) {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname.startsWith("192.168.") ||
    hostname.startsWith("10.") ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname) ||
    hostname.startsWith("169.254.")
  );
}

function isAllowedOrigin(origin?: string) {
  if (!origin) return true;
  if (configuredOrigins.includes("*") || configuredOrigins.includes(origin)) {
    return true;
  }
  try {
    const parsed = new URL(origin);
    return isPrivateHost(parsed.hostname);
  } catch {
    return false;
  }
}

const corsOrigin = (
  origin: string | undefined,
  callback: (error: Error | null, allow?: boolean) => void
) => {
  callback(null, isAllowedOrigin(origin));
};

const app = express();
app.disable("x-powered-by");
app.use(cors({ origin: corsOrigin, credentials: true }));
app.use(express.json());

function serveSinglePageApp(route: string, distPath: string) {
  app.use(route, express.static(distPath, { index: false, maxAge: "1h" }));
  app.use((request, response, next) => {
    if (
      request.method !== "GET" ||
      (request.path !== route && !request.path.startsWith(`${route}/`))
    ) {
      next();
      return;
    }
    response.sendFile(path.join(distPath, "index.html"));
  });
}

if (SERVE_STATIC_APPS) {
  const appsRoot = path.resolve(__dirname, "../..");
  serveSinglePageApp("/admin", path.join(appsRoot, "admin-web", "dist"));
  serveSinglePageApp("/join", path.join(appsRoot, "participant-web", "dist"));
  serveSinglePageApp("/participant", path.join(appsRoot, "participant-web", "dist"));
  serveSinglePageApp("/twin", path.join(appsRoot, "twin-web", "dist"));
  app.get("/", (_request, response) => {
    response.redirect("/join");
  });
}

const httpServer = createServer(app);
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: { origin: corsOrigin, credentials: true },
  pingInterval: HEARTBEAT_INTERVAL_MS,
  pingTimeout: STALE_AFTER_MS,
  transports: ["websocket", "polling"],
});
const sessions = new SessionStore({
  staleAfterMs: STALE_AFTER_MS,
  offlineAfterMs: OFFLINE_AFTER_MS,
});
const controls = new ControlEngine();
const activatedPerformanceSeats = new Set<string>();
const performanceTimers = new Set<NodeJS.Timeout>();
let performance: PerformanceState = {
  id: randomUUID(),
  status: "IDLE",
  countdownStartedAt: null,
  countdownSeconds: 3,
  activatedCount: 0,
  totalSeats: seatLayout.seatCodes.length,
  message: "빛을 켜 주세요",
  slogan: "함께 여는 미래",
  updatedAt: Date.now(),
};

function publishPerformance() {
  io.to(`event:${event.id}:admin`).emit("performance:update", performance);
  io.to(`event:${event.id}:participants`).emit("performance:update", performance);
}

function setPerformance(update: Partial<PerformanceState>) {
  performance = {
    ...performance,
    ...update,
    activatedCount: activatedPerformanceSeats.size,
    totalSeats: seatLayout.seatCodes.length,
    updatedAt: Date.now(),
  };
  publishPerformance();
  return performance;
}

function clearPerformanceTimers() {
  for (const timer of performanceTimers) clearTimeout(timer);
  performanceTimers.clear();
}

function schedulePerformanceTimer(delayMs: number, action: () => void) {
  const timer = setTimeout(() => {
    performanceTimers.delete(timer);
    action();
  }, delayMs);
  performanceTimers.add(timer);
}

function transitionToDiffusion() {
  if (performance.status !== "ACTIVE") return;
  clearPerformanceTimers();
  setPerformance({ status: "DIFFUSION" });
  schedulePerformanceTimer(4_500, () => {
    setPerformance({ status: "SLOGAN" });
  });
}

function startPerformanceCountdown(input: {
  countdownSeconds?: number;
  message?: string;
  slogan?: string;
}) {
  clearPerformanceTimers();
  activatedPerformanceSeats.clear();
  const countdownSeconds = Math.min(
    300,
    Math.max(1, input.countdownSeconds ?? performance.countdownSeconds ?? 3)
  );
  const started = setPerformance({
    id: randomUUID(),
    status: "COUNTDOWN",
    countdownStartedAt: Date.now(),
    countdownSeconds,
    message: input.message?.trim() || "빛을 켜 주세요",
    slogan: input.slogan?.trim() || "함께 여는 미래",
  });

  schedulePerformanceTimer(countdownSeconds * 1_000, () => {
    setPerformance({ status: "ACTIVE" });
  });
  return started;
}

function goToNextPerformanceStep(input: {
  countdownSeconds?: number;
  message?: string;
  slogan?: string;
}) {
  if (performance.status === "IDLE") {
    return startPerformanceCountdown(input);
  }
  if (performance.status === "COUNTDOWN") {
    clearPerformanceTimers();
    return setPerformance({ status: "ACTIVE" });
  }
  if (performance.status === "ACTIVE") {
    transitionToDiffusion();
    return performance;
  }
  if (performance.status === "DIFFUSION") {
    clearPerformanceTimers();
    return setPerformance({ status: "SLOGAN" });
  }
  clearPerformanceTimers();
  activatedPerformanceSeats.clear();
  return setPerformance({
    id: randomUUID(),
    status: "IDLE",
    countdownStartedAt: null,
    activatedCount: 0,
  });
}

function forcePerformanceStatus(input: {
  status: PerformanceStatus;
  countdownSeconds?: number;
  message?: string;
  slogan?: string;
}) {
  clearPerformanceTimers();

  if (input.status === "COUNTDOWN") {
    return startPerformanceCountdown(input);
  }

  if (input.status === "IDLE") {
    activatedPerformanceSeats.clear();
    return setPerformance({
      id: randomUUID(),
      status: "IDLE",
      countdownStartedAt: null,
      activatedCount: 0,
      message: input.message?.trim() || performance.message,
      slogan: input.slogan?.trim() || performance.slogan,
    });
  }

  if (input.status === "ACTIVE") {
    activatedPerformanceSeats.clear();
    return setPerformance({
      id: randomUUID(),
      status: "ACTIVE",
      countdownStartedAt: null,
      activatedCount: 0,
      message: input.message?.trim() || "빛을 켜 주세요",
      slogan: input.slogan?.trim() || performance.slogan,
    });
  }

  const next = setPerformance({
    status: input.status,
    countdownStartedAt: null,
    message: input.message?.trim() || performance.message,
    slogan: input.slogan?.trim() || performance.slogan,
  });

  if (input.status === "DIFFUSION") {
    schedulePerformanceTimer(4_500, () => {
      setPerformance({ status: "SLOGAN" });
    });
  }

  return next;
}

function snapshot(now = Date.now()): EventSnapshot {
  const participants = sessions.summaries(event.id, now);
  return {
    eventId: event.id,
    eventName: event.name,
    eventSubtitle: event.subtitle,
    waitingMessage: event.waitingMessage,
    status: getEventStatus(event, now),
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    online: participants.filter(({ status }) => status === "online").length,
    stale: participants.filter(({ status }) => status === "stale").length,
    offline: participants.filter(({ status }) => status === "offline").length,
    totalParticipants: seatLayout.seatCodes.length,
    totalConnections: io.engine.clientsCount,
    serverTime: now,
    heartbeatIntervalMs: HEARTBEAT_INTERVAL_MS,
    controlState: controls.state,
    latestCommand: controls.progress,
    seatLayout,
    seatStates: controls.seatStates(seatLayout.seatCodes),
    participants,
  };
}

function publishSnapshot() {
  const currentSnapshot = snapshot();
  io.to(`event:${event.id}:admin`).emit("event:snapshot", currentSnapshot);
  io.to(`event:${event.id}:participants`).emit("event:snapshot", currentSnapshot);
  io.to(`event:${event.id}:twin`).emit("twin:snapshot", currentSnapshot);
}

function publishCommandProgress(progress: CommandProgress | null = controls.progress) {
  if (!progress) return;
  io.to(`event:${event.id}:admin`).emit("command:progress", progress);
}

function issueCommand(
  request: ControlCommandRequest,
  executeAt: number,
  now = Date.now()
) {
  const target = request.target ?? { type: "ALL" as const };
  const targetSeatCodes = seatMap.resolve(target);
  if (targetSeatCodes.length === 0) {
    throw new Error("선택된 대상 좌석이 없습니다.");
  }
  const targetParticipants = sessions.onlineParticipantsForSeats(
    event.id,
    targetSeatCodes,
    now
  );
  const wave =
    request.type === "WAVE"
      ? {
          pattern: request.wave?.pattern ?? "LEFT_TO_RIGHT",
          durationMs: Math.min(
            10_000,
            Math.max(300, request.wave?.durationMs ?? 3_000)
          ),
          centerX: Math.min(1, Math.max(0, request.wave?.centerX ?? 0.5)),
          centerY: Math.min(1, Math.max(0, request.wave?.centerY ?? 0.5)),
        }
      : undefined;
  const seatColors =
    request.type === "FRAME" && !request.frameText
      ? Object.fromEntries(
          targetSeatCodes.map((seatCode) => {
            const color = request.seatColors?.[seatCode]?.toUpperCase();
            if (!color || !/^#[0-9A-F]{6}$/.test(color)) {
              throw new Error(`좌석 ${seatCode}의 프레임 색상이 올바르지 않습니다.`);
            }
            return [seatCode, color];
          })
        )
      : undefined;
  const seatExecuteAt = wave
    ? Object.fromEntries(
        createWaveTimings(
          seatMap.definitions(targetSeatCodes),
          executeAt,
          wave
        ).map((timing) => [timing.seatCode, timing.executeAt])
      )
    : undefined;
  const command = controls.issue({
    type: request.type,
    color: request.color,
    participantIds: targetParticipants.map(({ participantId }) => participantId),
    target,
    targetSeatCodes,
    executeAt,
    wave,
    frameText: request.frameText?.trim(),
    frameTextColor: request.frameTextColor ?? request.color,
    seatExecuteAt,
    seatColors,
    now,
  });

  for (const participant of targetParticipants) {
    if (!participant.socketId) continue;
    io.to(participant.socketId).emit("control:command", {
      ...command,
      color: command.seatColors?.[participant.seatCode] ?? command.color,
      seatColors: undefined,
      executeAt:
        command.seatExecuteAt?.[participant.seatCode] ?? command.executeAt,
    });
  }
  io.to(`event:${event.id}:twin`).emit("control:command", command);
  publishCommandProgress();
  publishSnapshot();
  return command;
}

const scenarios = new ScenarioEngine({
  dispatch: (step: ScenarioStep, executeAt) => {
    issueCommand(step.command, executeAt);
  },
  onUpdate: (run) => {
    io.to(`event:${event.id}:admin`).emit("scenario:run:update", run);
  },
  storagePath: process.env.SCENARIO_STORE_PATH ?? "data/scenarios.json",
});

function publishScenarioList() {
  io.to(`event:${event.id}:admin`).emit("scenario:list", scenarios.list());
}

app.get("/health/live", (_request, response) => {
  response.json({ ok: true, uptime: process.uptime(), now: Date.now() });
});

app.get("/health/ready", (_request, response) => {
  response.json({
    ok: true,
    websocket: true,
    sessions: snapshot(),
    now: Date.now(),
  });
});

app.get("/api/public/events/:eventId/bootstrap", (request, response) => {
  if (request.params.eventId !== event.id) {
    response
      .status(404)
      .json({ code: "EVENT_NOT_FOUND", message: "?됱궗瑜?李얠쓣 ???놁뒿?덈떎." });
    return;
  }
  response.json(snapshot());
});

app.get("/api/admin/events/:eventId/seats", (request, response) => {
  if (request.params.eventId !== event.id) {
    response.status(404).json({ code: "EVENT_NOT_FOUND" });
    return;
  }
  response.json({
    ...seatLayout,
    seats: seatLayout.seats.map((seat) => ({
      ...seat,
      token: seatMap.tokenFor(seat.code),
      participantUrl: `/participant?seat=${seat.code}&token=${seatMap.tokenFor(seat.code)}`,
    })),
  });
});

io.on("connection", (socket) => {
  socket.on("event:watch", ({ eventId }) => {
    if (eventId !== event.id) return;
    socket.join(`event:${event.id}:participants`);
    socket.emit("event:snapshot", snapshot());
    socket.emit("performance:update", performance);
  });

  socket.on("session:join", (payload, callback) => {
    if (payload.eventId !== event.id) {
      callback({ ok: false, message: "유효하지 않은 행사입니다." });
      return;
    }

    const requestedSeat = payload.seatCode
      ? seatMap.normalize(payload.seatCode)
      : undefined;
    if (!requestedSeat || !seatMap.has(requestedSeat)) {
      callback({ ok: false, message: "등록되지 않은 좌석입니다." });
      return;
    }
    if (
      !allowUnsafeSeatCode &&
      (!payload.seatToken ||
        !seatMap.verifyToken(requestedSeat, payload.seatToken))
    ) {
      callback({ ok: false, message: "좌석 QR 토큰이 유효하지 않습니다." });
      return;
    }

    const seatCode = requestedSeat;
    const now = Date.now();
    const participantId = payload.participantId || randomUUID();
    const seatOwner = sessions.participantForSeat(event.id, seatCode, now);
    if (seatOwner && seatOwner !== participantId) {
      callback({
        ok: false,
        message: "이미 다른 참가자가 사용 중인 좌석입니다.",
      });
      return;
    }
    const result = sessions.join({
      participantId,
      eventId: event.id,
      seatCode,
      socketId: socket.id,
      now,
    });

    if (result.replacedSocketId) {
      io.to(result.replacedSocketId).emit("session:replaced", {
        message: "같은 참가자 세션이 다른 연결에서 복구되었습니다.",
      });
      io.sockets.sockets.get(result.replacedSocketId)?.disconnect(true);
    }

    socket.data.participantId = participantId;
    socket.data.eventId = event.id;
    socket.join(`event:${event.id}:participants`);
    socket.emit("session:ready", {
      sessionId: socket.id,
      participantId,
      eventId: event.id,
      eventName: event.name,
      eventSubtitle: event.subtitle,
      waitingMessage: event.waitingMessage,
      status: getEventStatus(event, now),
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      seatCode,
      serverTime: now,
      heartbeatIntervalMs: HEARTBEAT_INTERVAL_MS,
      reconnected: result.reconnected,
      controlState: controls.stateForSeat(seatCode),
    });
    socket.emit("performance:update", performance);
    callback({ ok: true });
    publishSnapshot();
  });

  socket.on("admin:subscribe", ({ eventId }) => {
    if (eventId !== event.id) return;
    socket.join(`event:${event.id}:admin`);
    socket.emit("event:snapshot", snapshot());
    const progress = controls.progress;
    if (progress) socket.emit("command:progress", progress);
    socket.emit("scenario:list", scenarios.list());
    socket.emit("performance:update", performance);
    const activeRun = scenarios.activeRun;
    if (activeRun) socket.emit("scenario:run:update", activeRun);
  });

  socket.on("admin:event:updateTiming", (payload, callback) => {
    if (payload.eventId !== event.id) {
      callback({ ok: false, message: "유효하지 않은 행사입니다." });
      return;
    }

    if (!Number.isFinite(payload.startsAt)) {
      callback({ ok: false, message: "시작 시간이 올바르지 않습니다." });
      return;
    }

    const durationMs = Math.max(60_000, event.endsAt - event.startsAt);
    event = {
      ...event,
      name: payload.eventName?.trim() || event.name,
      subtitle: payload.eventSubtitle?.trim() || event.subtitle,
      startsAt: payload.startsAt,
      endsAt: payload.startsAt + durationMs,
    };
    clearPerformanceTimers();
    activatedPerformanceSeats.clear();
    setPerformance({
      id: randomUUID(),
      status: "IDLE",
      countdownStartedAt: null,
      activatedCount: 0,
    });
    publishSnapshot();
    callback({ ok: true, startsAt: event.startsAt, endsAt: event.endsAt });
  });

  socket.on("admin:layout:update", (payload, callback) => {
    if (payload.eventId !== event.id) {
      callback({ ok: false, message: "유효하지 않은 행사입니다." });
      return;
    }

    const rows = Math.round(payload.rows);
    const columns = Math.round(payload.columns);
    if (
      !Number.isFinite(rows) ||
      !Number.isFinite(columns) ||
      rows < 1 ||
      rows > 26 ||
      columns < 1 ||
      columns > 60 ||
      rows * columns > 1_000
    ) {
      callback({
        ok: false,
        message: "좌석 배치는 1~26행, 1~60열, 최대 1,000석까지 설정할 수 있습니다.",
      });
      return;
    }

    seatLayout = createSeatLayout(rows, columns);
    seatMap = new SeatMap(
      seatLayout,
      process.env.SEAT_TOKEN_SECRET ?? "development-seat-token-secret"
    );
    activatedPerformanceSeats.clear();
    setPerformance({
      activatedCount: 0,
      totalSeats: seatLayout.seatCodes.length,
    });
    publishSnapshot();
    callback({ ok: true, layout: seatLayout });
  });

  socket.on("twin:subscribe", ({ eventId }) => {
    if (eventId !== event.id) return;
    socket.join(`event:${event.id}:twin`);
    socket.emit("twin:snapshot", snapshot());
  });

  socket.on("admin:performance:start", (payload, callback) => {
    if (payload.eventId !== event.id) {
      callback({ ok: false, message: "유효하지 않은 행사입니다." });
      return;
    }

    const started = startPerformanceCountdown(payload);
    callback({ ok: true, performance: started });
  });

  socket.on("admin:performance:next", (payload, callback) => {
    if (payload.eventId !== event.id) {
      callback({ ok: false, message: "유효하지 않은 행사입니다." });
      return;
    }

    const next = goToNextPerformanceStep(payload);
    callback({ ok: true, performance: next });
  });

  socket.on("admin:performance:setStatus", (payload, callback) => {
    if (payload.eventId !== event.id) {
      callback({ ok: false, message: "유효하지 않은 행사입니다." });
      return;
    }

    const next = forcePerformanceStatus(payload);
    callback({ ok: true, performance: next });
  });

  socket.on("participant:light", (payload, callback) => {
    if (payload.eventId !== event.id) {
      callback({ ok: false, message: "유효하지 않은 행사입니다." });
      return;
    }

    try {
      const now = Date.now();
      const participant = sessions.onlineParticipantForSocket(
        event.id,
        socket.id,
        now
      );
      if (!participant) {
        callback({ ok: false, message: "온라인 참가자만 직접 점등할 수 있습니다." });
        return;
      }

      if (performance.status !== "ACTIVE") {
        callback({ ok: false, message: "아직 점등 시간이 아닙니다." });
        return;
      }
      activatedPerformanceSeats.add(participant.seatCode);

      const command = issueCommand(
        {
          type: "SET_COLOR",
          color: payload.color ?? "#FFFFFF",
          target: { type: "SEATS", seatCodes: [participant.seatCode] },
        },
        now,
        now
      );
      setPerformance({});
      const onlineCount = sessions.onlineParticipantIds(event.id, now).length;
      if (
        onlineCount > 0 &&
        activatedPerformanceSeats.size >= onlineCount
      ) {
        schedulePerformanceTimer(2_000, transitionToDiffusion);
      }
      callback({ ok: true, command });
    } catch (error) {
      callback({
        ok: false,
        message:
          error instanceof Error ? error.message : "직접 점등에 실패했습니다.",
      });
    }
  });

  socket.on("admin:command", (payload, callback) => {
    if (payload.eventId !== event.id) {
      callback({ ok: false, message: "유효하지 않은 행사입니다." });
      return;
    }

    try {
      const now = Date.now();
      const requestedLead = payload.leadTimeMs ?? DEFAULT_COMMAND_LEAD_MS;
      const leadTimeMs = Math.min(
        MAX_COMMAND_LEAD_MS,
        Math.max(MIN_COMMAND_LEAD_MS, requestedLead)
      );
      const target = payload.target ?? { type: "ALL" as const };
      const targetSeatCodes = seatMap.resolve(target);
      if (targetSeatCodes.length === 0) {
        throw new Error("?좏깮?????醫뚯꽍???놁뒿?덈떎.");
      }
      const targetParticipants = sessions.onlineParticipantsForSeats(
        event.id,
        targetSeatCodes,
        now
      );
      const wave =
        payload.type === "WAVE"
          ? {
              pattern: payload.wave?.pattern ?? "LEFT_TO_RIGHT",
              durationMs: Math.min(
                10_000,
                Math.max(300, payload.wave?.durationMs ?? 3_000)
              ),
              centerX: Math.min(
                1,
                Math.max(0, payload.wave?.centerX ?? 0.5)
              ),
              centerY: Math.min(
                1,
                Math.max(0, payload.wave?.centerY ?? 0.5)
              ),
            }
          : undefined;
      const waveStartsAt = now + leadTimeMs;
      const seatColors =
        payload.type === "FRAME" && !payload.frameText
          ? Object.fromEntries(
              targetSeatCodes.map((seatCode) => {
                const color = payload.seatColors?.[seatCode]?.toUpperCase();
                if (!color || !/^#[0-9A-F]{6}$/.test(color)) {
                  throw new Error(
                    `醫뚯꽍 ${seatCode}???꾨젅???됱긽???щ컮瑜댁? ?딆뒿?덈떎.`
                  );
                }
                return [seatCode, color];
              })
            )
          : undefined;
      const seatExecuteAt = wave
        ? Object.fromEntries(
            createWaveTimings(
              seatMap.definitions(targetSeatCodes),
              waveStartsAt,
              wave
            ).map((timing) => [timing.seatCode, timing.executeAt])
          )
        : undefined;
      const command = controls.issue({
        type: payload.type,
        color: payload.color,
        participantIds: targetParticipants.map(
          ({ participantId }) => participantId
        ),
        target,
        targetSeatCodes,
        executeAt: waveStartsAt,
        wave,
        frameText: payload.frameText?.trim(),
        frameTextColor: payload.frameTextColor ?? payload.color,
        seatExecuteAt,
        seatColors,
        now,
      });

      for (const participant of targetParticipants) {
        if (participant.socketId) {
          io.to(participant.socketId).emit("control:command", {
            ...command,
            color:
              command.seatColors?.[participant.seatCode] ?? command.color,
            seatColors: undefined,
            executeAt:
              command.seatExecuteAt?.[participant.seatCode] ??
              command.executeAt,
          });
        }
      }
      io.to(`event:${event.id}:twin`).emit("control:command", command);
      publishCommandProgress();
      publishSnapshot();
      callback({ ok: true, command });
    } catch (error) {
      callback({
        ok: false,
        message:
          error instanceof Error ? error.message : "紐낅졊??泥섎━?????놁뒿?덈떎.",
      });
    }
  });

  socket.on("admin:scenario:list", ({ eventId }) => {
    if (eventId === event.id) socket.emit("scenario:list", scenarios.list());
  });

  socket.on("admin:scenario:save", (payload, callback) => {
    if (payload.eventId !== event.id) {
      callback({ ok: false, message: "?좏슚?섏? ?딆? ?됱궗?낅땲??" });
      return;
    }
    try {
      const scenario = scenarios.save(payload.scenario);
      publishScenarioList();
      callback({ ok: true, scenario });
    } catch (error) {
      callback({
        ok: false,
        message:
          error instanceof Error ? error.message : "?쒕굹由ъ삤 ??μ뿉 ?ㅽ뙣?덉뒿?덈떎.",
      });
    }
  });

  socket.on("admin:scenario:run", (payload, callback) => {
    if (payload.eventId !== event.id) {
      callback({ ok: false, message: "?좏슚?섏? ?딆? ?됱궗?낅땲??" });
      return;
    }
    try {
      const run = scenarios.run(payload.scenarioId, {
        startDelayMs: payload.startDelayMs,
      });
      callback({ ok: true, run });
    } catch (error) {
      callback({
        ok: false,
        message:
          error instanceof Error ? error.message : "?쒕굹由ъ삤 ?ㅽ뻾???ㅽ뙣?덉뒿?덈떎.",
      });
    }
  });

  socket.on("admin:scenario:stop", (payload, callback) => {
    if (payload.eventId !== event.id) {
      callback({ ok: false, message: "?좏슚?섏? ?딆? ?됱궗?낅땲??" });
      return;
    }
    try {
      const run = scenarios.stop(payload.runId);
      issueCommand(
        { type: "LIGHT_OFF", target: { type: "ALL" } },
        Date.now() + MIN_COMMAND_LEAD_MS
      );
      callback({ ok: true, run });
    } catch (error) {
      callback({
        ok: false,
        message:
          error instanceof Error ? error.message : "?쒕굹由ъ삤 以묒????ㅽ뙣?덉뒿?덈떎.",
      });
    }
  });

  socket.on("command:ack", ({ commandId, participantId, latenessMs }) => {
    if (
      socket.data.participantId !== participantId ||
      !Number.isFinite(latenessMs) ||
      Math.abs(latenessMs) > 60_000 ||
      !controls.acknowledge(commandId, participantId, latenessMs)
    ) {
      return;
    }
    publishCommandProgress();
  });

  socket.on("client:heartbeat", (heartbeat) => {
    const serverReceivedAt = Date.now();
    if (!sessions.heartbeat(socket.id, heartbeat, serverReceivedAt)) return;

    socket.emit("time:sync", {
      clientTime: heartbeat.clientTime,
      serverReceivedAt,
      serverTime: Date.now(),
    });
  });

  socket.on("time:probe", ({ probeId, clientSentAt }) => {
    const serverReceivedAt = Date.now();
    socket.emit("time:probe:result", {
      probeId,
      clientSentAt,
      serverReceivedAt,
      serverSentAt: Date.now(),
    });
  });

  socket.on("disconnect", () => {
    if (sessions.disconnect(socket.id, Date.now())) {
      publishSnapshot();
    }
  });
});

const sweepTimer = setInterval(publishSnapshot, SESSION_SWEEP_INTERVAL_MS);
sweepTimer.unref();

httpServer.listen(PORT, "0.0.0.0", () => {
  console.log(`[server] http://localhost:${PORT}`);
  console.log(`[server] event starts at ${new Date(event.startsAt).toISOString()}`);
  console.log(`[server] allowed origins: ${configuredOrigins.join(", ")} + private LAN hosts`);
});
