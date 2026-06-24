import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";
import { io, type Socket } from "socket.io-client";
import {
  formatCountdown,
  calculateTimeSyncSample,
  getCountdownMs,
  getEventStatus,
  type ClientToServerEvents,
  type ControlCommand,
  type ControlState,
  type ConnectionStatus,
  type EventSnapshot,
  type PerformanceState,
  type ServerToClientEvents,
  type SessionReadyPayload,
  type TimeSyncSample,
  selectClockOffset,
} from "@mobile-led/shared-types";
import { useWakeLock } from "./use-wake-lock";

function defaultServerUrl() {
  const configured = import.meta.env.VITE_SERVER_URL;
  if (configured) return configured;
  const { protocol, hostname, port, origin } = window.location;
  if (hostname === "localhost" || hostname === "127.0.0.1") {
    return "http://localhost:3000";
  }
  if (["5173", "5174", "5175"].includes(port)) {
    return `${protocol}//${hostname}:3000`;
  }
  return origin;
}

const SERVER_URL = defaultServerUrl();
const EVENT_ID = import.meta.env.VITE_EVENT_ID ?? "launch-2026";
const DEFAULT_HEARTBEAT_MS = 10_000;

function getSeatCode() {
  const seat = new URLSearchParams(location.search).get("seat");
  return seat?.trim().toUpperCase() || "";
}

function getSeatToken() {
  return new URLSearchParams(location.search).get("token") ?? undefined;
}

export function App() {
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>("connecting");
  const [session, setSession] = useState<SessionReadyPayload | null>(null);
  const [eventSnapshot, setEventSnapshot] = useState<EventSnapshot | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [clientNow, setClientNow] = useState(Date.now());
  const [notice, setNotice] = useState("행사 서버에 연결하고 있습니다.");
  const [seatInput, setSeatInput] = useState(getSeatCode());
  const [enteredSeat, setEnteredSeat] = useState(getSeatCode());
  const [performance, setPerformance] = useState<PerformanceState | null>(null);
  const [activatedSelf, setActivatedSelf] = useState(false);
  const [controlState, setControlState] = useState<ControlState>({
    revision: 0,
    mode: "OFF",
    color: "#000000",
    commandId: null,
    updatedAt: 0,
    executeAt: 0,
  });
  const heartbeatMs = useRef(DEFAULT_HEARTBEAT_MS);
  const clockOffsetRef = useRef(0);
  const timeSamples = useRef<TimeSyncSample[]>([]);
  const commandTimer = useRef<number | null>(null);
  const performanceTimers = useRef<Set<number>>(new Set());
  const [lightingSelf, setLightingSelf] = useState(false);
  const { state: wakeLockState, request: requestWakeLock } = useWakeLock(
    connectionStatus === "online"
  );

  const socket = useMemo(
    () =>
      io(SERVER_URL, {
        autoConnect: false,
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 1_000,
        reconnectionDelayMax: 10_000,
        randomizationFactor: 0.4,
      }) as Socket<ServerToClientEvents, ClientToServerEvents>,
    []
  );

  useEffect(() => {
    const updateClockOffset = (offset: number) => {
      const rounded = Math.round(offset);
      clockOffsetRef.current = rounded;
      setClockOffset(rounded);
    };

    const acknowledgeAfterPaint = (
      commandId: string,
      executeAt: number
    ) => {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          const participantId = localStorage.getItem("mobile-led-participant-id");
          if (!participantId) return;
          const actualExecutedAt = Date.now();
          const estimatedServerExecutedAt =
            actualExecutedAt + clockOffsetRef.current;
          socket.emit("command:ack", {
            commandId,
            participantId,
            actualExecutedAt,
            estimatedServerExecutedAt,
            latenessMs: estimatedServerExecutedAt - executeAt,
          });
        });
      });
    };

    const applyScheduledState = (
      state: ControlState,
      reportExecution: boolean
    ) => {
      if (commandTimer.current !== null) {
        window.clearTimeout(commandTimer.current);
      }

      const execute = () => {
        setControlState(state);
        if (reportExecution && state.commandId) {
          acknowledgeAfterPaint(state.commandId, state.executeAt);
        }
      };
      const delay = state.executeAt - (Date.now() + clockOffsetRef.current);
      if (delay <= 0) {
        execute();
        return;
      }
      commandTimer.current = window.setTimeout(execute, delay);
    };

    const scheduleCommand = (command: ControlCommand) => {
      const mode =
        command.type === "LIGHT_OFF" || command.color === "#000000"
          ? "OFF"
          : "SOLID";
      applyScheduledState(
        {
          revision: 0,
          mode,
          color: command.color,
          commandId: command.commandId,
          updatedAt: command.executeAt,
          executeAt: command.executeAt,
        },
        true
      );
    };

    const runTimeSync = () => {
      timeSamples.current = [];
      for (let index = 0; index < 5; index += 1) {
        window.setTimeout(() => {
          const clientSentAt = Date.now();
          socket.emit("time:probe", {
            probeId: crypto.randomUUID(),
            clientSentAt,
          });
        }, index * 120);
      }
    };

    const sendHeartbeat = () => {
      const participantId = localStorage.getItem("mobile-led-participant-id");
      if (!socket.connected || !participantId) return;
      socket.emit("client:heartbeat", {
        participantId,
        clientTime: Date.now(),
        visibility: document.visibilityState,
      });
    };

    socket.on("connect", () => {
      setConnectionStatus("connecting");
      socket.emit("event:watch", { eventId: EVENT_ID });
      if (!enteredSeat) {
        setConnectionStatus("offline");
        setNotice("좌석번호를 입력하면 행사에 입장할 수 있습니다.");
        return;
      }
      setNotice("좌석과 세션을 확인하고 있습니다.");
      const participantId =
        localStorage.getItem("mobile-led-participant-id") ?? undefined;
      socket.emit(
        "session:join",
        {
          eventId: EVENT_ID,
          participantId,
          seatCode: enteredSeat,
          seatToken: getSeatToken(),
        },
        (result) => {
          if (!result.ok) {
            setConnectionStatus("offline");
            setNotice(result.message ?? "행사에 연결할 수 없습니다.");
          }
        }
      );
      runTimeSync();
    });
    socket.on("disconnect", () => {
      setConnectionStatus("stale");
      setNotice("네트워크 연결을 복구하고 있습니다.");
    });
    socket.io.on("reconnect_attempt", () => {
      setConnectionStatus("connecting");
      setNotice("행사 서버에 다시 연결하는 중입니다.");
    });
    socket.on("session:ready", (payload) => {
      setSession(payload);
      applyScheduledState(payload.controlState, Boolean(payload.controlState.commandId));
      heartbeatMs.current = payload.heartbeatIntervalMs;
      updateClockOffset(payload.serverTime - Date.now());
      setConnectionStatus("online");
      setNotice(
        payload.reconnected
          ? "연결이 복구되었습니다."
          : "모든 준비가 완료되었습니다."
      );
      localStorage.setItem("mobile-led-participant-id", payload.participantId);
      sendHeartbeat();
    });
    socket.on("event:snapshot", (snapshot) => {
      setEventSnapshot(snapshot);
      setSession((current) =>
        current
          ? {
              ...current,
              eventName: snapshot.eventName,
              eventSubtitle: snapshot.eventSubtitle,
              waitingMessage: snapshot.waitingMessage,
              status: snapshot.status,
              startsAt: snapshot.startsAt,
              endsAt: snapshot.endsAt,
              serverTime: snapshot.serverTime,
            }
          : current
      );
      updateClockOffset(snapshot.serverTime - Date.now());
    });
    socket.on("time:sync", ({ clientTime, serverTime }) => {
      const roundTrip = Date.now() - clientTime;
      if (timeSamples.current.length === 0) {
        updateClockOffset(serverTime + roundTrip / 2 - Date.now());
      }
    });
    socket.on(
      "time:probe:result",
      ({ clientSentAt, serverReceivedAt, serverSentAt }) => {
        const sample = calculateTimeSyncSample({
          clientSentAt,
          serverReceivedAt,
          serverSentAt,
          clientReceivedAt: Date.now(),
        });
        timeSamples.current = [...timeSamples.current, sample].slice(-10);
        updateClockOffset(selectClockOffset(timeSamples.current));
      }
    );
    socket.on("session:replaced", ({ message }) => {
      setConnectionStatus("offline");
      setNotice(message);
    });
    socket.on("control:state", (state) =>
      applyScheduledState(state, Boolean(state.commandId))
    );
    socket.on("control:command", scheduleCommand);
    socket.on("performance:update", (nextPerformance) => {
      setPerformance(nextPerformance);
      if (nextPerformance.status === "COUNTDOWN") setActivatedSelf(false);
    });
    socket.connect();

    let heartbeatTimer = 0;
    const scheduleHeartbeat = () => {
      heartbeatTimer = window.setTimeout(() => {
        sendHeartbeat();
        scheduleHeartbeat();
      }, heartbeatMs.current);
    };
    scheduleHeartbeat();
    document.addEventListener("visibilitychange", sendHeartbeat);

    return () => {
      window.clearTimeout(heartbeatTimer);
      if (commandTimer.current !== null) {
        window.clearTimeout(commandTimer.current);
      }
      for (const timer of performanceTimers.current) window.clearTimeout(timer);
      performanceTimers.current.clear();
      document.removeEventListener("visibilitychange", sendHeartbeat);
      socket.disconnect();
    };
  }, [socket, enteredSeat]);

  useEffect(() => {
    const timer = window.setInterval(() => setClientNow(Date.now()), 200);
    return () => window.clearInterval(timer);
  }, []);

  const serverNow = clientNow + clockOffset;
  const eventInfo = session ?? eventSnapshot;
  const eventStatus = eventInfo
    ? getEventStatus(eventInfo, serverNow)
    : "READY";
  const countdown = eventInfo
    ? formatCountdown(getCountdownMs(eventInfo.startsAt, serverNow))
    : "--:--:--";
  const statusLabel = {
    connecting: "연결 중",
    online: "온라인",
    stale: "재연결 중",
    offline: "오프라인",
  }[connectionStatus];

  const phaseMessage =
    eventStatus === "READY"
      ? eventInfo?.waitingMessage ?? notice
      : eventStatus === "RUNNING"
        ? "행사가 시작되었습니다."
        : "행사가 종료되었습니다. 함께해 주셔서 감사합니다.";

  const wakeLockLabel = {
    active: "화면 유지 중",
    idle: "화면 유지 켜기",
    denied: "화면 유지 다시 시도",
    unsupported: "자동 잠금 해제 필요",
  }[wakeLockState];

  const controlActive =
    controlState.commandId !== null && controlState.mode === "SOLID";
  const performanceStatus = performance?.status ?? "IDLE";
  const isWaitingForPerformance =
    Boolean(enteredSeat) &&
    eventStatus === "RUNNING" &&
    performanceStatus === "IDLE";
  const performanceCountdown =
    performance?.status === "COUNTDOWN" && performance.countdownStartedAt
      ? Math.max(
          1,
          Math.ceil(
            (performance.countdownStartedAt +
              performance.countdownSeconds * 1_000 -
              serverNow) /
              1_000
          )
        )
      : null;
  const performanceCount: number | null = null;
  const canSelfLight =
    connectionStatus === "online" &&
    performanceStatus === "ACTIVE" &&
    !lightingSelf &&
    !activatedSelf;

  const startPerformanceLight = () => {
    if (!canSelfLight) return;
    setLightingSelf(true);
    setActivatedSelf(true);
    socket.emit(
        "participant:light",
        {
          eventId: EVENT_ID,
          color: "#FFFFFF",
        },
        (result) => {
          setLightingSelf(false);
          if (result.ok) {
            setActivatedSelf(true);
          } else {
            setActivatedSelf(false);
            setNotice(result.message ?? "직접 점등에 실패했습니다.");
          }
        }
      );
  };

  const enterSeat = (event: FormEvent) => {
    event.preventDefault();
    const nextSeat = seatInput.trim().toUpperCase();
    if (!nextSeat) {
      setNotice("좌석번호를 입력해 주세요.");
      return;
    }
    setSeatInput(nextSeat);
    setEnteredSeat(nextSeat);
    setSession(null);
    setConnectionStatus("connecting");
  };

  return (
    <main
      className={`screen phase-${eventStatus.toLowerCase()} ${controlActive ? "control-active" : ""}`}
      style={{ "--led-color": controlState.color } as CSSProperties}
    >
      <div className="aurora" />
      <div className="noise" />
      <div className="event-title-fixed">
        <strong>{eventInfo?.eventName ?? "새로운 미래를 열어가는 빛"}</strong>
        <span>{eventInfo?.eventSubtitle ?? "2026 출범식 LIGHT SHOW"}</span>
      </div>
      {controlActive && (
        <div
          className={`led-output ${controlState.mode.toLowerCase()}`}
          aria-label={
            controlState.mode === "OFF"
              ? "전체 소등 상태"
              : `점등 색상 ${controlState.color}`
          }
        />
      )}
      {(isWaitingForPerformance ||
        (performanceStatus !== "IDLE" && performanceStatus !== "ACTIVE")) && (
        <section
          className={`performance-stage ${
            isWaitingForPerformance ? "awaiting" : performanceStatus.toLowerCase()
          }`}
        >
          {isWaitingForPerformance && (
            <>
              <span className="stage-kicker">행사 시작 시간이 되었습니다</span>
              <h2>곧 카운트다운이<br />시작됩니다</h2>
              <button className="self-light-button locked" type="button" disabled>
                잠금 · 관리자 시작 대기
              </button>
            </>
          )}
          {performanceStatus === "COUNTDOWN" && (
            <>
              <span className="stage-kicker">곧 시작합니다</span>
              <strong>{performanceCountdown ?? 1}</strong>
              <button className="self-light-button locked" type="button" disabled>
                잠금 · 카운트다운 대기
              </button>
            </>
          )}
          {performanceStatus === "DIFFUSION" && (
            <>
              <div className="diffusion-burst" />
              <p className="diffusion-caption">빛이 번지고 있습니다</p>
            </>
          )}
          {performanceStatus === "SLOGAN" && (
            <>
              <h2>{performance?.slogan ?? "함께 여는 미래"}</h2>
              <p>TOGETHER<br />WE BUILD THE FUTURE</p>
            </>
          )}
        </section>
      )}
      {performanceStatus === "ACTIVE" && (
        <section className={`activation-overlay ${activatedSelf ? "done" : ""}`}>
          <span>{activatedSelf ? "빛이 시작됩니다" : performance?.message ?? "빛을 켜 주세요"}</span>
          <strong>
            {performance?.activatedCount ?? 0}/{performance?.totalSeats ?? 300}
          </strong>
          {!activatedSelf && (
            <button
              className="self-light-button"
              type="button"
              disabled={!canSelfLight}
              onClick={startPerformanceLight}
            >
              내 빛 켜기
            </button>
          )}
        </section>
      )}

      <header className="mobile-header">
        <div className={`status ${connectionStatus}`}>
          <span />
          {statusLabel}
        </div>
        <button
          className={`wake-lock ${wakeLockState}`}
          type="button"
          onClick={() => void requestWakeLock()}
          disabled={wakeLockState === "active"}
        >
          {wakeLockLabel}
        </button>
      </header>

      <section className="content">
        <span className="kicker">MOBILE AUDIENCE LED</span>
        <h1>{eventInfo?.eventName ?? "행사에 연결하고 있습니다"}</h1>
        {!enteredSeat && (
          <form className="seat-entry" onSubmit={enterSeat}>
            <label>
              <span>좌석번호 입력</span>
              <input
                value={seatInput}
                onChange={(event) => setSeatInput(event.target.value.toUpperCase())}
                placeholder="예: A01"
                autoCapitalize="characters"
              />
            </label>
            <button type="submit">입장하기</button>
          </form>
        )}
        {eventStatus === "READY" && (
          <div className="countdown" aria-label={`행사 시작까지 ${countdown}`}>
            {countdown}
          </div>
        )}
        {eventStatus === "RUNNING" && !isWaitingForPerformance && (
          <div className="live-mark">LIVE</div>
        )}
        <p>{connectionStatus === "online" ? phaseMessage : notice}</p>
        {wakeLockState === "unsupported" && (
          <p className="device-guide">
            기기 설정에서 화면 자동 잠금을 해제해 주세요.
          </p>
        )}
      </section>

      <footer>
        <div className="seat">
          <span>YOUR SEAT</span>
          <strong>{session?.seatCode ?? (enteredSeat || "-")}</strong>
        </div>
        <div className="sync">
          <span>SERVER SYNC</span>
          <strong>
            {connectionStatus === "online"
              ? `${clockOffset >= 0 ? "+" : ""}${clockOffset}ms`
              : "--"}
          </strong>
        </div>
      </footer>
    </main>
  );
}
