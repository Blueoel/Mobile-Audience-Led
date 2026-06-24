export type ConnectionStatus = "connecting" | "online" | "stale" | "offline";
export type EventStatus = "READY" | "RUNNING" | "ENDED";
export type ControlMode = "OFF" | "SOLID";
export type ControlCommandType =
  | "LIGHT_ON"
  | "SET_COLOR"
  | "LIGHT_OFF"
  | "WAVE"
  | "FRAME";
export type WavePattern =
  | "LEFT_TO_RIGHT"
  | "RIGHT_TO_LEFT"
  | "CENTER_OUT"
  | "RADIAL_OUT";

export interface WaveConfig {
  pattern: WavePattern;
  durationMs: number;
  centerX: number;
  centerY: number;
}
export type ControlTargetType = "ALL" | "SEATS" | "ROW" | "COLUMN" | "RECT";

export interface ControlTarget {
  type: ControlTargetType;
  seatCodes?: string[];
  row?: number;
  column?: number;
  fromRow?: number;
  toRow?: number;
  fromColumn?: number;
  toColumn?: number;
}

export interface SeatDefinition {
  code: string;
  row: number;
  column: number;
  x: number;
  y: number;
  enabled: boolean;
}

export interface SeatLayout {
  rows: number;
  columns: number;
  seatCodes: string[];
  seats: SeatDefinition[];
}

export function createSeatLayout(rows = 15, columns = 20): SeatLayout {
  const seatCodes: string[] = [];
  const seats: SeatDefinition[] = [];
  for (let row = 0; row < rows; row += 1) {
    const rowLabel = String.fromCharCode(65 + row);
    for (let column = 0; column < columns; column += 1) {
      const code = `${rowLabel}${String(column + 1).padStart(2, "0")}`;
      seatCodes.push(code);
      seats.push({
        code,
        row,
        column,
        x: columns <= 1 ? 0.5 : column / (columns - 1),
        y: rows <= 1 ? 0.5 : row / (rows - 1),
        enabled: true,
      });
    }
  }
  return { rows, columns, seatCodes, seats };
}

export interface ControlState {
  revision: number;
  mode: ControlMode;
  color: string;
  commandId: string | null;
  updatedAt: number;
  executeAt: number;
}

export interface ControlCommand {
  commandId: string;
  type: ControlCommandType;
  color: string;
  frameText?: string;
  frameTextColor?: string;
  issuedAt: number;
  executeAt: number;
  target: ControlTarget;
  targetSeatCodes: string[];
  wave?: WaveConfig;
  seatExecuteAt?: Record<string, number>;
  seatColors?: Record<string, string>;
}

export interface ControlCommandRequest {
  type: ControlCommandType;
  color?: string;
  frameText?: string;
  frameTextColor?: string;
  target?: ControlTarget;
  wave?: Partial<WaveConfig> & { pattern: WavePattern };
  seatColors?: Record<string, string>;
}

export interface ScenarioStep {
  id: string;
  label: string;
  offsetMs: number;
  command: ControlCommandRequest;
}

export interface Scenario {
  id: string;
  name: string;
  version: number;
  steps: ScenarioStep[];
  updatedAt: number;
}

export type ScenarioRunStatus =
  | "SCHEDULED"
  | "RUNNING"
  | "COMPLETED"
  | "STOPPED"
  | "FAILED";

export interface ScenarioRun {
  id: string;
  scenarioId: string;
  scenarioName: string;
  status: ScenarioRunStatus;
  startsAt: number;
  currentStepIndex: number;
  completedSteps: number;
  totalSteps: number;
  stoppedAt: number | null;
  error: string | null;
}

export interface CommandProgress extends ControlCommand {
  targetCount: number;
  ackedCount: number;
  pendingCount: number;
  completionRate: number;
  completedAt: number | null;
  earlyCount: number;
  lateCount: number;
  minLatenessMs: number | null;
  maxLatenessMs: number | null;
  p50LatenessMs: number | null;
  p95LatenessMs: number | null;
  p99LatenessMs: number | null;
}

export interface TimeSyncSample {
  offsetMs: number;
  roundTripMs: number;
}

export function calculateTimeSyncSample(input: {
  clientSentAt: number;
  serverReceivedAt: number;
  serverSentAt: number;
  clientReceivedAt: number;
}): TimeSyncSample {
  const roundTripMs =
    input.clientReceivedAt -
    input.clientSentAt -
    (input.serverSentAt - input.serverReceivedAt);
  const offsetMs =
    ((input.serverReceivedAt - input.clientSentAt) +
      (input.serverSentAt - input.clientReceivedAt)) /
    2;
  return { offsetMs, roundTripMs: Math.max(0, roundTripMs) };
}

export function selectClockOffset(samples: TimeSyncSample[]) {
  if (samples.length === 0) return 0;
  const candidates = [...samples]
    .sort((left, right) => left.roundTripMs - right.roundTripMs)
    .slice(0, Math.min(3, samples.length))
    .map(({ offsetMs }) => offsetMs)
    .sort((left, right) => left - right);
  return candidates[Math.floor(candidates.length / 2)] ?? 0;
}

export interface EventTiming {
  startsAt: number;
  endsAt: number;
}

export function getEventStatus(
  timing: EventTiming,
  now: number
): EventStatus {
  if (now < timing.startsAt) return "READY";
  if (now < timing.endsAt) return "RUNNING";
  return "ENDED";
}

export function getCountdownMs(startsAt: number, serverNow: number) {
  return Math.max(0, startsAt - serverNow);
}

export function formatCountdown(milliseconds: number) {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1_000));
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;

  return [hours, minutes, seconds]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
}

export interface ParticipantSessionSummary {
  participantId: string;
  seatCode: string;
  status: Exclude<ConnectionStatus, "connecting">;
  connectedAt: number;
  lastSeenAt: number;
  reconnectCount: number;
  visibility: DocumentVisibilityState;
}

export interface SeatVisualState {
  seatCode: string;
  mode: ControlMode;
  color: string;
  commandId: string | null;
  executeAt: number;
}

export interface EventSnapshot extends EventTiming {
  eventId: string;
  eventName: string;
  eventSubtitle: string;
  waitingMessage: string;
  status: EventStatus;
  online: number;
  stale: number;
  offline: number;
  totalParticipants: number;
  totalConnections: number;
  serverTime: number;
  heartbeatIntervalMs: number;
  controlState: ControlState;
  latestCommand: CommandProgress | null;
  seatLayout: SeatLayout;
  seatStates: SeatVisualState[];
  participants: ParticipantSessionSummary[];
}

export interface SessionReadyPayload extends EventTiming {
  sessionId: string;
  participantId: string;
  eventId: string;
  eventName: string;
  eventSubtitle: string;
  waitingMessage: string;
  status: EventStatus;
  seatCode: string;
  serverTime: number;
  heartbeatIntervalMs: number;
  reconnected: boolean;
  controlState: ControlState;
}

export interface ParticipantHeartbeat {
  participantId: string;
  clientTime: number;
  visibility: DocumentVisibilityState;
}

export type PerformanceStatus =
  | "IDLE"
  | "COUNTDOWN"
  | "ACTIVE"
  | "DIFFUSION"
  | "SLOGAN";

export interface PerformanceState {
  id: string;
  status: PerformanceStatus;
  countdownStartedAt: number | null;
  countdownSeconds: number;
  activatedCount: number;
  totalSeats: number;
  message: string;
  slogan: string;
  updatedAt: number;
}

export interface ServerToClientEvents {
  "session:ready": (payload: SessionReadyPayload) => void;
  "event:snapshot": (payload: EventSnapshot) => void;
  "time:sync": (payload: {
    clientTime: number;
    serverReceivedAt: number;
    serverTime: number;
  }) => void;
  "time:probe:result": (payload: {
    probeId: string;
    clientSentAt: number;
    serverReceivedAt: number;
    serverSentAt: number;
  }) => void;
  "session:replaced": (payload: { message: string }) => void;
  "control:state": (payload: ControlState) => void;
  "control:command": (payload: ControlCommand) => void;
  "command:progress": (payload: CommandProgress) => void;
  "twin:snapshot": (payload: EventSnapshot) => void;
  "scenario:list": (payload: Scenario[]) => void;
  "scenario:run:update": (payload: ScenarioRun) => void;
  "performance:update": (payload: PerformanceState) => void;
}

export interface ClientToServerEvents {
  "event:watch": (payload: { eventId: string }) => void;
  "session:join": (
    payload: {
      eventId: string;
      participantId?: string;
      seatCode?: string;
      seatToken?: string;
    },
    callback: (result: { ok: boolean; message?: string }) => void
  ) => void;
  "client:heartbeat": (payload: ParticipantHeartbeat) => void;
  "participant:light": (
    payload: {
      eventId: string;
      color?: string;
    },
    callback: (result: {
      ok: boolean;
      command?: ControlCommand;
      message?: string;
    }) => void
  ) => void;
  "admin:performance:start": (
    payload: {
      eventId: string;
      countdownSeconds?: number;
      message?: string;
      slogan?: string;
    },
    callback: (result: {
      ok: boolean;
      performance?: PerformanceState;
      message?: string;
    }) => void
  ) => void;
  "admin:performance:next": (
    payload: {
      eventId: string;
      countdownSeconds?: number;
      message?: string;
      slogan?: string;
    },
    callback: (result: {
      ok: boolean;
      performance?: PerformanceState;
      message?: string;
    }) => void
  ) => void;
  "admin:performance:setStatus": (
    payload: {
      eventId: string;
      status: PerformanceStatus;
      countdownSeconds?: number;
      message?: string;
      slogan?: string;
    },
    callback: (result: {
      ok: boolean;
      performance?: PerformanceState;
      message?: string;
    }) => void
  ) => void;
  "admin:subscribe": (payload: { eventId: string }) => void;
  "admin:event:updateTiming": (
    payload: {
      eventId: string;
      startsAt: number;
      eventName?: string;
      eventSubtitle?: string;
    },
    callback: (result: {
      ok: boolean;
      startsAt?: number;
      endsAt?: number;
      message?: string;
    }) => void
  ) => void;
  "admin:layout:update": (
    payload: {
      eventId: string;
      rows: number;
      columns: number;
    },
    callback: (result: {
      ok: boolean;
      layout?: SeatLayout;
      message?: string;
    }) => void
  ) => void;
  "twin:subscribe": (payload: { eventId: string }) => void;
  "admin:command": (
    payload: {
      eventId: string;
      type: ControlCommandType;
      color?: string;
      leadTimeMs?: number;
      target?: ControlTarget;
      wave?: Partial<WaveConfig> & { pattern: WavePattern };
      frameText?: string;
      frameTextColor?: string;
      seatColors?: Record<string, string>;
    },
    callback: (result: {
      ok: boolean;
      command?: ControlCommand;
      message?: string;
    }) => void
  ) => void;
  "admin:scenario:list": (payload: { eventId: string }) => void;
  "admin:scenario:save": (
    payload: {
      eventId: string;
      scenario: {
        id?: string;
        name: string;
        steps: ScenarioStep[];
      };
    },
    callback: (result: {
      ok: boolean;
      scenario?: Scenario;
      message?: string;
    }) => void
  ) => void;
  "admin:scenario:run": (
    payload: {
      eventId: string;
      scenarioId: string;
      startDelayMs?: number;
    },
    callback: (result: {
      ok: boolean;
      run?: ScenarioRun;
      message?: string;
    }) => void
  ) => void;
  "admin:scenario:stop": (
    payload: { eventId: string; runId: string },
    callback: (result: {
      ok: boolean;
      run?: ScenarioRun;
      message?: string;
    }) => void
  ) => void;
  "command:ack": (payload: {
    commandId: string;
    participantId: string;
    actualExecutedAt: number;
    estimatedServerExecutedAt: number;
    latenessMs: number;
  }) => void;
  "time:probe": (payload: {
    probeId: string;
    clientSentAt: number;
  }) => void;
}
