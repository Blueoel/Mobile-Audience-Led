import type {
  SeatDefinition,
  WaveConfig,
  WavePattern,
} from "@mobile-led/shared-types";

export interface WaveTiming {
  seatCode: string;
  delayMs: number;
  executeAt: number;
}

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value));
}

export function waveProgress(
  seat: SeatDefinition,
  pattern: WavePattern,
  centerX = 0.5,
  centerY = 0.5
) {
  if (pattern === "LEFT_TO_RIGHT") return seat.x;
  if (pattern === "RIGHT_TO_LEFT") return 1 - seat.x;
  if (pattern === "CENTER_OUT") {
    const maxDistance = Math.max(centerX, 1 - centerX) || 1;
    return clamp01(Math.abs(seat.x - centerX) / maxDistance);
  }

  const distance = Math.hypot(seat.x - centerX, seat.y - centerY);
  const maxDistance = Math.max(
    Math.hypot(centerX, centerY),
    Math.hypot(1 - centerX, centerY),
    Math.hypot(centerX, 1 - centerY),
    Math.hypot(1 - centerX, 1 - centerY)
  );
  return clamp01(distance / (maxDistance || 1));
}

export function createWaveTimings(
  seats: SeatDefinition[],
  startsAt: number,
  config: WaveConfig
): WaveTiming[] {
  return seats.map((seat) => {
    const delayMs = Math.round(
      waveProgress(
        seat,
        config.pattern,
        config.centerX,
        config.centerY
      ) * config.durationMs
    );
    return {
      seatCode: seat.code,
      delayMs,
      executeAt: startsAt + delayMs,
    };
  });
}
