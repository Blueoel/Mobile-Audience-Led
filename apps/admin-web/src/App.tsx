import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { io, type Socket } from "socket.io-client";
import {
  formatCountdown,
  getCountdownMs,
  type ClientToServerEvents,
  type CommandProgress,
  type EventSnapshot,
  type PerformanceState,
  type ServerToClientEvents,
} from "@mobile-led/shared-types";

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

function defaultTwinUrl() {
  const configured = import.meta.env.VITE_TWIN_URL;
  if (configured) return configured;
  const { protocol, hostname, port, origin } = window.location;
  if (["5173", "5174", "5175"].includes(port)) {
    return `${protocol}//${hostname}:5175`;
  }
  return `${origin}/twin`;
}

const SERVER_URL = defaultServerUrl();
const EVENT_ID = import.meta.env.VITE_EVENT_ID ?? "launch-2026";
const TWIN_URL = defaultTwinUrl();

const LIGHT_MESSAGE = "빛을 켜 주세요";
const DEFAULT_SLOGAN = "함께 여는 미래";
const COLOR_PRESETS = [
  "#FFFFFF",
  "#FFE45E",
  "#FF9F2E",
  "#FF5C5C",
  "#A65CFF",
  "#426BFF",
  "#2FA8FF",
  "#36D399",
];

function toDateTimeLocal(timestamp: number) {
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  const seconds = String(date.getSeconds()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}`;
}

function fromDateTimeLocal(value: string) {
  const match = value.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/
  );
  if (!match) return null;
  const [, year, month, day, hour, minute, second = "0"] = match;
  const parsed = new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
    0
  ).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

function formatDateTime(timestamp?: number | null) {
  if (!timestamp) return "-";
  return new Intl.DateTimeFormat("ko-KR", {
    dateStyle: "medium",
    timeStyle: "medium",
    timeZone: "Asia/Seoul",
  }).format(timestamp);
}

function performanceLabel(status: PerformanceState["status"] | "START_WAIT") {
  return {
    START_WAIT: "시작 시간 대기",
    IDLE: "카운트다운 대기",
    COUNTDOWN: "카운트다운 진행",
    ACTIVE: "개인 점등 가능",
    DIFFUSION: "빛의 확산",
    SLOGAN: "슬로건 노출",
  }[status];
}

function performanceIcon(status: PerformanceState["status"]) {
  return {
    IDLE: "⏳",
    COUNTDOWN: "①",
    ACTIVE: "☀",
    DIFFUSION: "✦",
    SLOGAN: "T",
  }[status];
}

function applyBrightness(hexColor: string, brightness: number) {
  const normalized = hexColor.replace("#", "");
  const ratio = Math.max(0.2, Math.min(1, brightness / 100));
  const channels = [0, 2, 4].map((index) =>
    Math.round(parseInt(normalized.slice(index, index + 2), 16) * ratio)
  );
  return `#${channels
    .map((channel) => channel.toString(16).padStart(2, "0"))
    .join("")}`.toUpperCase();
}

export function App() {
  const [connected, setConnected] = useState(false);
  const [snapshot, setSnapshot] = useState<EventSnapshot | null>(null);
  const [performance, setPerformance] = useState<PerformanceState | null>(null);
  const [commandProgress, setCommandProgress] =
    useState<CommandProgress | null>(null);
  const [selectedColor, setSelectedColor] = useState("#FFFFFF");
  const [brightness, setBrightness] = useState(85);
  const [startsAtInput, setStartsAtInput] = useState("");
  const [eventTitleInput, setEventTitleInput] = useState("");
  const [eventSubtitleInput, setEventSubtitleInput] = useState("");
  const [performanceCountdownInput, setPerformanceCountdownInput] = useState(30);
  const [layoutRowsInput, setLayoutRowsInput] = useState(15);
  const [layoutColumnsInput, setLayoutColumnsInput] = useState(20);
  const [notice, setNotice] = useState("관리자 컨트롤러가 준비되었습니다.");
  const [eventFormDirty, setEventFormDirty] = useState(false);
  const [layoutFormDirty, setLayoutFormDirty] = useState(false);
  const startsAtInputRef = useRef("");
  const [clientNow, setClientNow] = useState(Date.now());
  const [clockOffset, setClockOffset] = useState(0);

  const socket = useMemo(
    () =>
      io(SERVER_URL, {
        autoConnect: false,
        transports: ["websocket"],
      }) as Socket<ServerToClientEvents, ClientToServerEvents>,
    []
  );

  useEffect(() => {
    const onConnect = () => {
      setConnected(true);
      socket.emit("admin:subscribe", { eventId: EVENT_ID });
    };
    const onDisconnect = () => setConnected(false);
    const onSnapshot = (nextSnapshot: EventSnapshot) => {
      setSnapshot(nextSnapshot);
      setClockOffset(nextSnapshot.serverTime - Date.now());
    };

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("event:snapshot", onSnapshot);
    socket.on("command:progress", setCommandProgress);
    socket.on("performance:update", setPerformance);

    if (socket.connected) onConnect();
    else socket.connect();

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("event:snapshot", onSnapshot);
      socket.off("command:progress", setCommandProgress);
      socket.off("performance:update", setPerformance);
      socket.disconnect();
    };
  }, [socket]);

  useEffect(() => {
    const timer = window.setInterval(() => setClientNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!snapshot || eventFormDirty) return;
    const nextStartsAtInput = toDateTimeLocal(snapshot.startsAt);
    startsAtInputRef.current = nextStartsAtInput;
    setStartsAtInput(nextStartsAtInput);
    setEventTitleInput(snapshot.eventName);
    setEventSubtitleInput(snapshot.eventSubtitle);
  }, [
    eventFormDirty,
    snapshot?.startsAt,
    snapshot?.eventName,
    snapshot?.eventSubtitle,
  ]);

  useEffect(() => {
    if (!snapshot || layoutFormDirty) return;
    setLayoutRowsInput(snapshot.seatLayout.rows);
    setLayoutColumnsInput(snapshot.seatLayout.columns);
  }, [layoutFormDirty, snapshot?.seatLayout.rows, snapshot?.seatLayout.columns]);

  const serverNow = clientNow + clockOffset;
  const parsedStartsAt = fromDateTimeLocal(startsAtInput);
  const startsIn = snapshot
    ? formatCountdown(getCountdownMs(snapshot.startsAt, serverNow))
    : "--:--:--";
  const status = performance?.status ?? "IDLE";
  const startReached = snapshot ? serverNow >= snapshot.startsAt : false;
  const previewStatus = !startReached ? "START_WAIT" : status;
  const countdownLeft =
    performance?.status === "COUNTDOWN" && performance.countdownStartedAt
      ? formatCountdown(
          Math.max(
            0,
            performance.countdownStartedAt +
              performance.countdownSeconds * 1_000 -
              serverNow
          )
        )
      : "00:00:00";
  const capacity = snapshot?.seatLayout.seatCodes.length ?? 300;
  const onlineRate = snapshot
    ? Math.round((snapshot.online / Math.max(1, capacity)) * 1000) / 10
    : 0;
  const activatedRate = performance
    ? Math.round((performance.activatedCount / Math.max(1, performance.totalSeats)) * 1000) / 10
    : 0;
  const commandColor = applyBrightness(selectedColor, brightness);
  const seatDots = snapshot?.seatLayout.seatCodes.slice(0, 420) ?? [];

  const previewTitle =
    previewStatus === "START_WAIT"
      ? "대기 화면"
      : previewStatus === "IDLE"
        ? "카운트다운 시작 대기"
        : previewStatus === "COUNTDOWN"
          ? "곧 시작합니다"
          : previewStatus === "ACTIVE"
            ? "빛이 시작됩니다"
            : previewStatus === "DIFFUSION"
              ? "빛의 확산 효과"
              : "슬로건 노출";
  const previewMessage =
    previewStatus === "START_WAIT"
      ? startsIn
      : previewStatus === "IDLE"
        ? "관리자가 카운트다운을 시작합니다"
        : previewStatus === "COUNTDOWN"
          ? countdownLeft
          : previewStatus === "ACTIVE"
            ? `${performance?.activatedCount ?? 0}/${performance?.totalSeats ?? capacity}`
            : previewStatus === "DIFFUSION"
              ? "반짝이는 빛이 퍼집니다"
              : performance?.slogan ?? DEFAULT_SLOGAN;

  const updateEventInfo = () => {
    const startsAt = fromDateTimeLocal(startsAtInputRef.current || startsAtInput);
    if (!startsAt) {
      setNotice("올바른 시작 시간을 선택해 주세요.");
      return;
    }

    socket.emit(
      "admin:event:updateTiming",
      {
        eventId: EVENT_ID,
        startsAt,
        eventName: eventTitleInput.trim() || snapshot?.eventName,
        eventSubtitle: eventSubtitleInput.trim() || snapshot?.eventSubtitle,
      },
      (result) => {
        if (result.ok) {
          setEventFormDirty(false);
          setNotice(`행사 정보가 저장되었습니다. 시작 시간: ${formatDateTime(startsAt)}`);
        } else {
          setNotice(result.message ?? "행사 정보 저장에 실패했습니다.");
        }
      }
    );
  };

  const updateLayout = () => {
    socket.emit(
      "admin:layout:update",
      {
        eventId: EVENT_ID,
        rows: layoutRowsInput,
        columns: layoutColumnsInput,
      },
      (result) => {
        if (result.ok) {
          setLayoutFormDirty(false);
          setNotice(
            `좌석 배치가 ${result.layout?.rows ?? layoutRowsInput}행 × ${
              result.layout?.columns ?? layoutColumnsInput
            }열로 저장되었습니다.`
          );
        } else {
          setNotice(result.message ?? "좌석 배치 저장에 실패했습니다.");
        }
      }
    );
  };

  const setStartAfterSeconds = (seconds: number) => {
    const nextValue = toDateTimeLocal(Date.now() + seconds * 1_000);
    startsAtInputRef.current = nextValue;
    setStartsAtInput(nextValue);
    setEventFormDirty(true);
  };

  const startPerformanceCountdown = () => {
    const countdownSeconds = Math.max(
      1,
      Math.min(300, Math.round(performanceCountdownInput))
    );

    socket.emit(
      "admin:performance:start",
      {
        eventId: EVENT_ID,
        countdownSeconds,
        message: LIGHT_MESSAGE,
        slogan: DEFAULT_SLOGAN,
      },
      (result) => {
        setNotice(
          result.ok
            ? `${countdownSeconds}초 카운트다운을 시작했습니다.`
            : result.message ?? "카운트다운 시작에 실패했습니다."
        );
      }
    );
  };

  const nextPerformanceStep = () => {
    socket.emit(
      "admin:performance:next",
      {
        eventId: EVENT_ID,
        countdownSeconds: performanceCountdownInput,
        message: LIGHT_MESSAGE,
        slogan: DEFAULT_SLOGAN,
      },
      (result) => {
        setNotice(
          result.ok
            ? "다음 단계로 전환했습니다."
            : result.message ?? "다음 단계 실행에 실패했습니다."
        );
      }
    );
  };

  const setPerformanceStatus = (nextStatus: PerformanceState["status"]) => {
    socket.emit(
      "admin:performance:setStatus",
      {
        eventId: EVENT_ID,
        status: nextStatus,
        countdownSeconds: performanceCountdownInput,
        message: LIGHT_MESSAGE,
        slogan: DEFAULT_SLOGAN,
      },
      (result) => {
        setNotice(
          result.ok
            ? `${performanceLabel(nextStatus)} 단계로 전환했습니다.`
            : result.message ?? "단계 전환에 실패했습니다."
        );
      }
    );
  };

  const sendCommand = (type: "SET_COLOR" | "LIGHT_OFF", color = commandColor) => {
    socket.emit(
      "admin:command",
      {
        eventId: EVENT_ID,
        type,
        color,
        leadTimeMs: 0,
        target: { type: "ALL" },
      },
      (result) => {
        setNotice(
          result.ok
            ? type === "LIGHT_OFF"
              ? "전체 OFF 명령을 보냈습니다."
              : "비상 전체 점등 명령을 보냈습니다."
            : result.message ?? "명령 전송에 실패했습니다."
        );
      }
    );
  };

  return (
    <main className="admin-shell">
      <section className="controller-hero">
        <div>
          <button type="button" className="back-button" aria-label="뒤로가기">
            ‹
          </button>
          <span>{snapshot?.eventName ?? "2026 출범식"}</span>
          <strong>{snapshot?.eventSubtitle ?? "LIGHT SHOW"}</strong>
        </div>
        <span className={`connection-pill ${connected ? "online" : "offline"}`}>
          {connected ? "서버 연결됨" : "서버 연결 안 됨"}
        </span>
      </section>

      <section className="control-room">
        <article className="status-card attendance-card">
          <span>참가자 접속 현황</span>
          <div className="big-number">
            {snapshot?.online ?? 0}<em>/ {capacity}</em>
          </div>
          <small>접속률 {onlineRate}%</small>
          <div className="progress-track">
            <i style={{ width: `${Math.min(100, onlineRate)}%` }} />
          </div>
        </article>

        <article className="status-card seat-card">
          <span>실시간 좌석 현황</span>
          <div
            className="seat-map-mini"
            style={
              {
                "--seat-columns": snapshot?.seatLayout.columns ?? 20,
              } as CSSProperties
            }
          >
            {seatDots.map((seatCode) => {
              const isOnline = snapshot?.participants.some(
                (participant) =>
                  participant.seatCode === seatCode && participant.status === "online"
              );
              const isActivated = performance?.status !== "IDLE"
                && snapshot?.seatStates.some(
                  (seat) => seat.seatCode === seatCode && seat.mode === "SOLID"
                );
              return (
                <i
                  key={seatCode}
                  className={isActivated ? "activated" : isOnline ? "online" : ""}
                  title={seatCode}
                />
              );
            })}
          </div>
          {capacity > seatDots.length && (
            <small>좌석이 많아 일부만 미리보기로 표시됩니다.</small>
          )}
        </article>
      </section>

      <section className="operator-layout">
        <article className="control-panel">
          <h2>시나리오 컨트롤</h2>
          <div className="scenario-buttons">
            <button type="button" onClick={() => setPerformanceStatus("IDLE")}>
              <b>⏳</b>
              대기
            </button>
            <button type="button" onClick={startPerformanceCountdown}>
              <b>①</b>
              카운트다운
            </button>
            <button type="button" onClick={() => sendCommand("SET_COLOR")}>
              <b>☀</b>
              비상 전체 점등
            </button>
            <button type="button" onClick={() => setPerformanceStatus("DIFFUSION")}>
              <b>✦</b>
              빛의 확산
            </button>
            <button type="button" onClick={() => setPerformanceStatus("SLOGAN")}>
              <b>T</b>
              슬로건 표시
            </button>
            <button type="button" className="danger" onClick={() => sendCommand("LIGHT_OFF")}>
              <b>⏻</b>
              종료/OFF
            </button>
          </div>
        </article>

        <article className="control-panel">
          <h2>색상 선택</h2>
          <div className="color-row">
            {COLOR_PRESETS.map((color) => (
              <button
                key={color}
                type="button"
                className={selectedColor === color ? "selected" : ""}
                style={{ background: color }}
                aria-label={`${color} 선택`}
                onClick={() => setSelectedColor(color)}
              />
            ))}
            <input
              type="color"
              value={selectedColor}
              onChange={(event) => setSelectedColor(event.target.value)}
              aria-label="직접 색상 선택"
            />
          </div>
          <label className="brightness-control">
            <span>밝기 조절</span>
            <input
              type="range"
              min={20}
              max={100}
              value={brightness}
              onChange={(event) => setBrightness(Number(event.target.value))}
            />
            <strong>{brightness}%</strong>
          </label>
        </article>
      </section>

      <section className="operator-layout">
        <article className="preview-card">
          <span>운영자 미리보기 화면</span>
          <div className="phone-preview">
            <div className="phone-top">
              <i>‹</i>
              <strong>실시간 미리보기</strong>
              <i />
            </div>
            <div className={`preview-visual ${previewStatus.toLowerCase()}`}>
              <div className="preview-particles" />
              <h3>{previewTitle}</h3>
              <p>{previewMessage}</p>
            </div>
            <div className="preview-meta">
              <div>
                <span>현재 단계</span>
                <strong>{performanceLabel(previewStatus)}</strong>
              </div>
              <div>
                <span>남은 시간</span>
                <strong>{previewStatus === "COUNTDOWN" ? countdownLeft : startsIn}</strong>
              </div>
            </div>
            <button type="button" onClick={nextPerformanceStep}>
              다음 단계 실행
            </button>
          </div>
        </article>

        <article className="settings-card">
          <h2>행사 설정</h2>
          <div className="settings-grid">
            <label>
              <span>주 타이틀</span>
              <input
                value={eventTitleInput}
                onChange={(event) => {
                  setEventFormDirty(true);
                  setEventTitleInput(event.target.value);
                }}
                placeholder="예: 2026 출범식"
              />
            </label>
            <label>
              <span>서브 타이틀</span>
              <input
                value={eventSubtitleInput}
                onChange={(event) => {
                  setEventFormDirty(true);
                  setEventSubtitleInput(event.target.value);
                }}
                placeholder="예: LIGHT SHOW"
              />
            </label>
            <label>
              <span>행사 시작 시간</span>
              <input
                type="datetime-local"
                step={1}
                value={startsAtInput}
                onChange={(event) => {
                  setEventFormDirty(true);
                  startsAtInputRef.current = event.target.value;
                  setStartsAtInput(event.target.value);
                }}
              />
            </label>
            <label>
              <span>카운트다운 초</span>
              <input
                type="number"
                min={1}
                max={300}
                value={performanceCountdownInput}
                onChange={(event) =>
                  setPerformanceCountdownInput(Number(event.target.value))
                }
              />
            </label>
            <button type="button" onClick={() => setStartAfterSeconds(30)}>
              시작 시간을 30초 뒤로
            </button>
            <button type="button" onClick={updateEventInfo}>
              행사 정보 저장
            </button>
          </div>
          <div className="saved-info">
            <div>
              <span>저장된 시작 시간</span>
              <strong>{formatDateTime(snapshot?.startsAt)}</strong>
            </div>
            <div>
              <span>입력 중인 시작 시간</span>
              <strong>{formatDateTime(parsedStartsAt)}</strong>
            </div>
          </div>
        </article>
      </section>

      <section className="settings-card layout-card">
        <div>
          <h2>좌석/인원 배치 설정</h2>
          <p>행사장 구조에 맞게 행과 열을 바꾸면 참가자 총원과 좌석 코드가 즉시 갱신됩니다.</p>
        </div>
        <div className="layout-form">
          <label>
            <span>행 수</span>
            <input
              type="number"
              min={1}
              max={26}
              value={layoutRowsInput}
              onChange={(event) => {
                setLayoutFormDirty(true);
                setLayoutRowsInput(Number(event.target.value));
              }}
            />
          </label>
          <label>
            <span>열 수</span>
            <input
              type="number"
              min={1}
              max={60}
              value={layoutColumnsInput}
              onChange={(event) => {
                setLayoutFormDirty(true);
                setLayoutColumnsInput(Number(event.target.value));
              }}
            />
          </label>
          <div className="layout-total">
            <span>예상 총 좌석</span>
            <strong>{Math.max(0, layoutRowsInput * layoutColumnsInput)}명</strong>
          </div>
          <button type="button" onClick={updateLayout}>
            좌석 배치 저장
          </button>
        </div>
      </section>

      <section className="footer-status">
        <div>
          <span>현재 단계</span>
          <strong>
            {performanceIcon(status)} {performanceLabel(status)}
          </strong>
        </div>
        <div>
          <span>개인 점등</span>
          <strong>
            {performance?.activatedCount ?? 0}/{performance?.totalSeats ?? capacity} ·{" "}
            {activatedRate}%
          </strong>
        </div>
        <div>
          <span>최근 명령</span>
          <strong>
            {commandProgress
              ? `${commandProgress.completionRate}% 완료`
              : "아직 명령 없음"}
          </strong>
        </div>
        <a href={TWIN_URL} target="_blank" rel="noreferrer">
          전광판 보기
        </a>
      </section>

      <p className="notice">{notice}</p>
    </main>
  );
}
