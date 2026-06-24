import { randomUUID } from "node:crypto";
import type {
  CommandProgress,
  ControlCommand,
  ControlCommandType,
  ControlState,
  ControlTarget,
  SeatVisualState,
  WaveConfig,
} from "@mobile-led/shared-types";

const WHITE = "#FFFFFF";
const BLACK = "#000000";
const HEX_COLOR = /^#[0-9A-F]{6}$/;

interface CommandRecord {
  command: ControlCommand;
  targets: Set<string>;
  acknowledgements: Map<string, number>;
  completedAt: number | null;
}

export function normalizeColor(value: string | undefined) {
  const color = value?.trim().toUpperCase();
  return color && HEX_COLOR.test(color) ? color : null;
}

export class ControlEngine {
  #state: ControlState = {
    revision: 0,
    mode: "OFF",
    color: BLACK,
    commandId: null,
    updatedAt: Date.now(),
    executeAt: Date.now(),
  };

  #latest: CommandRecord | null = null;
  readonly #seatStates = new Map<string, SeatVisualState>();

  get state(): ControlState {
    return { ...this.#state };
  }

  stateForSeat(seatCode: string): ControlState {
    const state = this.#seatStates.get(seatCode);
    if (!state) return this.state;
    return {
      revision: this.#state.revision,
      mode: state.mode,
      color: state.color,
      commandId: state.commandId,
      updatedAt: state.executeAt,
      executeAt: state.executeAt,
    };
  }

  seatStates(seatCodes: string[]) {
    return seatCodes.map(
      (seatCode): SeatVisualState =>
        this.#seatStates.get(seatCode) ?? {
          seatCode,
          mode: "OFF",
          color: BLACK,
          commandId: null,
          executeAt: 0,
        }
    );
  }

  issue(input: {
    type: ControlCommandType;
    color?: string;
    participantIds: string[];
    target: ControlTarget;
    targetSeatCodes: string[];
    executeAt: number;
    wave?: WaveConfig;
    frameText?: string;
    frameTextColor?: string;
    seatExecuteAt?: Record<string, number>;
    seatColors?: Record<string, string>;
    now?: number;
  }) {
    const now = input.now ?? Date.now();
    const color =
      input.type === "LIGHT_OFF"
        ? BLACK
        : input.type === "LIGHT_ON"
        ? WHITE
        : input.type === "FRAME"
          ? BLACK
          : normalizeColor(input.color);
    const frameTextColor =
      input.type === "FRAME" && input.frameText
        ? normalizeColor(input.frameTextColor ?? input.color) ?? WHITE
        : undefined;

    if (!color) {
      throw new Error("색상은 #RRGGBB 형식이어야 합니다.");
    }

    const command: ControlCommand = {
      commandId: randomUUID(),
      type: input.type,
      color,
      issuedAt: now,
      executeAt: input.executeAt,
      target: input.target,
      targetSeatCodes: input.targetSeatCodes,
      wave: input.wave,
      frameText: input.frameText,
      frameTextColor,
      seatExecuteAt: input.seatExecuteAt,
      seatColors: input.seatColors,
    };
    const targets = new Set(input.participantIds);

    this.#state = {
      revision: this.#state.revision + 1,
      mode: input.type === "LIGHT_OFF" ? "OFF" : "SOLID",
      color,
      commandId: command.commandId,
      updatedAt: input.executeAt,
      executeAt: input.executeAt,
    };
    for (const seatCode of input.targetSeatCodes) {
      const seatExecuteAt = input.seatExecuteAt?.[seatCode] ?? input.executeAt;
      const seatColor = input.seatColors?.[seatCode] ?? color;
      this.#seatStates.set(seatCode, {
        seatCode,
        mode:
          input.type === "LIGHT_OFF" || seatColor === BLACK ? "OFF" : "SOLID",
        color: seatColor,
        commandId: command.commandId,
        executeAt: seatExecuteAt,
      });
    }
    this.#latest = {
      command,
      targets,
      acknowledgements: new Map(),
      completedAt: targets.size === 0 ? now : null,
    };

    return command;
  }

  acknowledge(
    commandId: string,
    participantId: string,
    latenessMs: number,
    now = Date.now()
  ) {
    const record = this.#latest;
    if (
      !record ||
      record.command.commandId !== commandId ||
      !record.targets.has(participantId)
    ) {
      return false;
    }

    if (!record.acknowledgements.has(participantId)) {
      record.acknowledgements.set(participantId, Math.round(latenessMs));
    }
    if (
      record.acknowledgements.size === record.targets.size &&
      record.completedAt === null
    ) {
      record.completedAt = now;
    }
    return true;
  }

  get progress(): CommandProgress | null {
    if (!this.#latest) return null;

    const targetCount = this.#latest.targets.size;
    const ackedCount = this.#latest.acknowledgements.size;
    const latenessValues = [...this.#latest.acknowledgements.values()].sort(
      (left, right) => left - right
    );
    const percentile = (ratio: number) => {
      if (latenessValues.length === 0) return null;
      const index = Math.ceil(ratio * latenessValues.length) - 1;
      return latenessValues[Math.max(0, index)] ?? null;
    };
    return {
      ...this.#latest.command,
      targetCount,
      ackedCount,
      pendingCount: Math.max(0, targetCount - ackedCount),
      completionRate:
        targetCount === 0 ? 100 : Math.round((ackedCount / targetCount) * 1000) / 10,
      completedAt: this.#latest.completedAt,
      earlyCount: latenessValues.filter((value) => value < 0).length,
      lateCount: latenessValues.filter((value) => value > 0).length,
      minLatenessMs: latenessValues[0] ?? null,
      maxLatenessMs: latenessValues.at(-1) ?? null,
      p50LatenessMs: percentile(0.5),
      p95LatenessMs: percentile(0.95),
      p99LatenessMs: percentile(0.99),
    };
  }
}
