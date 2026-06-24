import type {
  ParticipantHeartbeat,
  ParticipantSessionSummary,
} from "@mobile-led/shared-types";

interface ParticipantSession {
  participantId: string;
  eventId: string;
  seatCode: string;
  socketId: string | null;
  connectedAt: number;
  lastSeenAt: number;
  disconnectedAt: number | null;
  reconnectCount: number;
  visibility: DocumentVisibilityState;
}

export interface SessionStoreOptions {
  staleAfterMs: number;
  offlineAfterMs: number;
}

export class SessionStore {
  readonly #sessions = new Map<string, ParticipantSession>();
  readonly #participantBySocket = new Map<string, string>();

  constructor(private readonly options: SessionStoreOptions) {}

  join(input: {
    participantId: string;
    eventId: string;
    seatCode: string;
    socketId: string;
    now: number;
  }) {
    const existing = this.#sessions.get(input.participantId);
    const replacedSocketId =
      existing?.socketId && existing.socketId !== input.socketId
        ? existing.socketId
        : null;

    if (replacedSocketId) {
      this.#participantBySocket.delete(replacedSocketId);
    }

    const session: ParticipantSession = existing
      ? {
          ...existing,
          eventId: input.eventId,
          seatCode: input.seatCode,
          socketId: input.socketId,
          lastSeenAt: input.now,
          disconnectedAt: null,
          reconnectCount: existing.reconnectCount + 1,
          visibility: "visible",
        }
      : {
          participantId: input.participantId,
          eventId: input.eventId,
          seatCode: input.seatCode,
          socketId: input.socketId,
          connectedAt: input.now,
          lastSeenAt: input.now,
          disconnectedAt: null,
          reconnectCount: 0,
          visibility: "visible",
        };

    this.#sessions.set(input.participantId, session);
    this.#participantBySocket.set(input.socketId, input.participantId);

    return {
      session,
      reconnected: Boolean(existing),
      replacedSocketId,
    };
  }

  heartbeat(socketId: string, heartbeat: ParticipantHeartbeat, now: number) {
    const participantId = this.#participantBySocket.get(socketId);
    if (!participantId || participantId !== heartbeat.participantId) {
      return false;
    }

    const session = this.#sessions.get(participantId);
    if (!session || session.socketId !== socketId) {
      return false;
    }

    session.lastSeenAt = now;
    session.visibility = heartbeat.visibility;
    return true;
  }

  disconnect(socketId: string, now: number) {
    const participantId = this.#participantBySocket.get(socketId);
    if (!participantId) return false;

    this.#participantBySocket.delete(socketId);
    const session = this.#sessions.get(participantId);
    if (!session || session.socketId !== socketId) return false;

    session.socketId = null;
    session.disconnectedAt = now;
    return true;
  }

  statusOf(session: ParticipantSession, now: number): ParticipantSessionSummary["status"] {
    if (!session.socketId) {
      const disconnectedFor = now - (session.disconnectedAt ?? session.lastSeenAt);
      return disconnectedFor >= this.options.offlineAfterMs ? "offline" : "stale";
    }

    return now - session.lastSeenAt >= this.options.staleAfterMs ? "stale" : "online";
  }

  summaries(eventId: string, now: number): ParticipantSessionSummary[] {
    return [...this.#sessions.values()]
      .filter((session) => session.eventId === eventId)
      .map((session) => ({
        participantId: session.participantId,
        seatCode: session.seatCode,
        status: this.statusOf(session, now),
        connectedAt: session.connectedAt,
        lastSeenAt: session.lastSeenAt,
        reconnectCount: session.reconnectCount,
        visibility: session.visibility,
      }))
      .sort((left, right) => left.seatCode.localeCompare(right.seatCode));
  }

  onlineParticipantIds(eventId: string, now: number) {
    return [...this.#sessions.values()]
      .filter(
        (session) =>
          session.eventId === eventId &&
          this.statusOf(session, now) === "online"
      )
      .map((session) => session.participantId);
  }

  onlineParticipantForSocket(eventId: string, socketId: string, now: number) {
    const participantId = this.#participantBySocket.get(socketId);
    if (!participantId) return null;
    const session = this.#sessions.get(participantId);
    if (
      !session ||
      session.eventId !== eventId ||
      session.socketId !== socketId ||
      this.statusOf(session, now) !== "online"
    ) {
      return null;
    }
    return {
      participantId: session.participantId,
      seatCode: session.seatCode,
      socketId: session.socketId,
    };
  }

  onlineParticipantsForSeats(
    eventId: string,
    seatCodes: string[],
    now: number
  ) {
    const requested = new Set(seatCodes);
    return [...this.#sessions.values()]
      .filter(
        (session) =>
          session.eventId === eventId &&
          requested.has(session.seatCode) &&
          this.statusOf(session, now) === "online"
      )
      .map((session) => ({
        participantId: session.participantId,
        seatCode: session.seatCode,
        socketId: session.socketId,
      }));
  }

  participantForSeat(eventId: string, seatCode: string, now: number) {
    return [...this.#sessions.values()].find(
      (session) =>
        session.eventId === eventId &&
        session.seatCode === seatCode &&
        this.statusOf(session, now) !== "offline"
    )?.participantId;
  }
}
