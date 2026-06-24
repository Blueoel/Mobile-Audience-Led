import type { EventTiming } from "@mobile-led/shared-types";

const DEFAULT_START_DELAY_MS = 205_000;
const DEFAULT_DURATION_MS = 2 * 60 * 60 * 1_000;

function positiveNumber(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseStartAt(value: string | undefined, now: number) {
  if (!value) {
    return now + positiveNumber(
      process.env.EVENT_START_DELAY_MS,
      DEFAULT_START_DELAY_MS
    );
  }

  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`EVENT_START_AT is not a valid date: ${value}`);
  }
  return parsed;
}

export interface EventConfig extends EventTiming {
  id: string;
  name: string;
  subtitle: string;
  waitingMessage: string;
}

export function createEventConfig(now = Date.now()): EventConfig {
  const startsAt = parseStartAt(process.env.EVENT_START_AT, now);
  const durationMs = positiveNumber(
    process.env.EVENT_DURATION_MS,
    DEFAULT_DURATION_MS
  );

  return {
    id: process.env.EVENT_ID ?? "launch-2026",
    name: process.env.EVENT_NAME ?? "새로운 미래를 준비중입니다",
    subtitle: process.env.EVENT_SUBTITLE ?? "2026 출범식 LIGHT SHOW",
    waitingMessage:
      process.env.EVENT_WAITING_MESSAGE ??
      "잠시 후 모든 화면이 하나의 빛으로 연결됩니다.",
    startsAt,
    endsAt: startsAt + durationMs,
  };
}
