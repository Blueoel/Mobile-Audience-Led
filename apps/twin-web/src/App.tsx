import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { io, type Socket } from "socket.io-client";
import type {
  ClientToServerEvents,
  ControlCommand,
  ControlState,
  EventSnapshot,
  ParticipantSessionSummary,
  SeatVisualState,
  ServerToClientEvents,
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

const SERVER_URL = defaultServerUrl();
const EVENT_ID = import.meta.env.VITE_EVENT_ID ?? "launch-2026";

function normalizeSeatCode(seatCode: string) {
  const match = /^([A-Z]+)0*(\d+)$/.exec(seatCode);
  return match ? `${match[1]}${String(Number(match[2])).padStart(2, "0")}` : seatCode;
}

export function App() {
  const [connected, setConnected] = useState(false);
  const [snapshot, setSnapshot] = useState<EventSnapshot | null>(null);
  const [controlState, setControlState] = useState<ControlState | null>(null);
  const [seatStates, setSeatStates] = useState<Map<string, SeatVisualState>>(
    new Map()
  );
  const [frameOverlay, setFrameOverlay] = useState<{
    text: string;
    color: string;
  } | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const commandCleanup = useRef<() => void>(() => undefined);
  const waveTimers = useRef<Set<number>>(new Set());
  const controlRevision = useRef(-1);
  const serverOffset = useRef(0);

  const socket = useMemo(
    () =>
      io(SERVER_URL, {
        autoConnect: false,
        reconnection: true,
        reconnectionDelay: 1_000,
        reconnectionDelayMax: 10_000,
      }) as Socket<ServerToClientEvents, ClientToServerEvents>,
    []
  );

  useEffect(() => {
    socket.on("connect", () => {
      setConnected(true);
      socket.emit("twin:subscribe", { eventId: EVENT_ID });
    });
    socket.on("disconnect", () => setConnected(false));
    socket.on("twin:snapshot", (nextSnapshot) => {
      setSnapshot(nextSnapshot);
      const latestCommand = nextSnapshot.latestCommand;
      if (latestCommand?.type === "FRAME" && latestCommand.frameText) {
        setFrameOverlay({
          text: latestCommand.frameText,
          color: latestCommand.frameTextColor ?? "#FFFFFF",
        });
      } else if (latestCommand?.type === "LIGHT_OFF") {
        setFrameOverlay(null);
      }
      serverOffset.current = nextSnapshot.serverTime - Date.now();
      if (nextSnapshot.controlState.revision > controlRevision.current) {
        controlRevision.current = nextSnapshot.controlState.revision;
        commandCleanup.current();
        for (const timer of waveTimers.current) window.clearTimeout(timer);
        waveTimers.current.clear();
        for (const state of nextSnapshot.seatStates) {
          const apply = () =>
            setSeatStates((current) => {
              const next = new Map(current);
              next.set(state.seatCode, state);
              return next;
            });
          const delay =
            state.executeAt - (Date.now() + serverOffset.current);
          if (delay <= 0) apply();
          else {
            const timer = window.setTimeout(apply, delay);
            waveTimers.current.add(timer);
          }
        }
        setControlState(nextSnapshot.controlState);
      }
    });
    socket.on("control:command", (command) => {
      commandCleanup.current();
      for (const timer of waveTimers.current) window.clearTimeout(timer);
      waveTimers.current.clear();
      if (command.type !== "FRAME" || !command.frameText) {
        setFrameOverlay(null);
      }
      setControlState({
        revision: 0,
        mode: command.type === "LIGHT_OFF" ? "OFF" : "SOLID",
        color: command.color,
        commandId: command.commandId,
        updatedAt: command.executeAt,
        executeAt: command.executeAt,
      });
      for (const seatCode of command.targetSeatCodes) {
        const executeAt =
          command.seatExecuteAt?.[seatCode] ?? command.executeAt;
        const seatColor = command.seatColors?.[seatCode] ?? command.color;
        const state: SeatVisualState = {
          seatCode,
          mode:
            command.type === "LIGHT_OFF" || seatColor === "#000000"
              ? "OFF"
              : "SOLID",
          color: seatColor,
          commandId: command.commandId,
          executeAt,
        };
        const apply = () =>
          setSeatStates((current) => {
            const next = new Map(current);
            next.set(seatCode, state);
            return next;
          });
        const delay = executeAt - (Date.now() + serverOffset.current);
        if (delay <= 0) apply();
        else {
          const timer = window.setTimeout(apply, delay);
          waveTimers.current.add(timer);
        }
      }
      if (command.type === "FRAME" && command.frameText) {
        const applyOverlay = () =>
          setFrameOverlay({
            text: command.frameText ?? "",
            color: command.frameTextColor ?? "#FFFFFF",
          });
        const delay = command.executeAt - (Date.now() + serverOffset.current);
        if (delay <= 0) applyOverlay();
        else {
          const timer = window.setTimeout(applyOverlay, delay);
          waveTimers.current.add(timer);
        }
      }
    });
    socket.connect();

    const onFullscreen = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => {
      commandCleanup.current();
      for (const timer of waveTimers.current) window.clearTimeout(timer);
      document.removeEventListener("fullscreenchange", onFullscreen);
      socket.disconnect();
    };
  }, [socket]);

  const participantBySeat = useMemo(() => {
    const entries = (snapshot?.participants ?? []).map(
      (participant) =>
        [normalizeSeatCode(participant.seatCode), participant] as const
    );
    return new Map<string, ParticipantSessionSummary>(entries);
  }, [snapshot?.participants]);

  const layout = snapshot?.seatLayout;
  const activeState = controlState ?? snapshot?.controlState;
  const activeColor = activeState?.mode === "SOLID" ? activeState.color : "#000000";

  const toggleFullscreen = async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await document.documentElement.requestFullscreen();
    }
  };

  return (
    <main className={`twin ${fullscreen ? "is-fullscreen" : ""}`}>
      <header>
        <div>
          <span className="eyebrow">DIGITAL TWIN · MAPPED 300 SEATS</span>
          <h1>{snapshot?.eventName ?? "행사장 상태를 연결하고 있습니다"}</h1>
        </div>
        <div className="header-actions">
          <div className={`connection ${connected ? "online" : ""}`}>
            <span />
            {connected ? "LIVE" : "RECONNECTING"}
          </div>
          <button type="button" onClick={() => void toggleFullscreen()}>
            {fullscreen ? "전체 화면 종료" : "전광판 전체 화면"}
          </button>
        </div>
      </header>

      <section className="summary">
        <div><span>온라인</span><strong>{snapshot?.online ?? 0}</strong></div>
        <div><span>불안정</span><strong>{snapshot?.stale ?? 0}</strong></div>
        <div><span>오프라인</span><strong>{snapshot?.offline ?? 0}</strong></div>
        <div className="color-summary">
          <span>현재 출력</span>
          <i style={{ backgroundColor: activeColor }} />
          <strong>{activeState?.mode ?? "OFF"}</strong>
        </div>
      </section>

      <section
        className={`seat-grid ${frameOverlay ? "has-vector-text" : ""}`}
        style={{ "--columns": layout?.columns ?? 20 } as CSSProperties}
      >
        {(layout?.seatCodes ?? []).map((seatCode) => {
          const participant = participantBySeat.get(seatCode);
          const status = participant?.status ?? "empty";
          const seatState = seatStates.get(seatCode);
          const lit = Boolean(participant) && seatState?.mode === "SOLID";
          const seatColor = lit ? seatState?.color ?? "#000000" : "#111722";
          return (
            <div
              className={`seat ${status} ${lit ? "lit" : ""}`}
              key={seatCode}
              style={{ "--seat-color": seatColor } as CSSProperties}
              title={`${seatCode} · ${participant?.status ?? "미접속"}`}
            >
              <span>{seatCode}</span>
            </div>
          );
        })}
        {frameOverlay && (
          <div
            className="vector-text-overlay"
            style={{ "--text-color": frameOverlay.color } as CSSProperties}
            aria-label={`전광판 문구 ${frameOverlay.text}`}
          >
            {frameOverlay.text}
          </div>
        )}
      </section>

      <footer>
        <span>좌석 색상은 참가자 화면과 동일한 executeAt 시각에 반영됩니다.</span>
        <strong>
          {layout ? `${layout.rows} × ${layout.columns} · ${layout.seatCodes.length}석` : "좌석 구성 로딩 중"}
        </strong>
      </footer>
    </main>
  );
}
