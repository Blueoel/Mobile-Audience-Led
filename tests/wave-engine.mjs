import assert from "node:assert/strict";
import { createSeatLayout } from "../packages/shared-types/dist/index.js";
import {
  createWaveTimings,
  waveProgress,
} from "../apps/server/dist/wave-engine.js";

const layout = createSeatLayout(15, 20);
const a01 = layout.seats.find(({ code }) => code === "A01");
const a20 = layout.seats.find(({ code }) => code === "A20");
const h10 = layout.seats.find(({ code }) => code === "H10");

assert.equal(waveProgress(a01, "LEFT_TO_RIGHT"), 0);
assert.equal(waveProgress(a20, "LEFT_TO_RIGHT"), 1);
assert.equal(waveProgress(a01, "RIGHT_TO_LEFT"), 1);
assert.equal(waveProgress(a20, "RIGHT_TO_LEFT"), 0);
assert.ok(waveProgress(h10, "CENTER_OUT") < waveProgress(a01, "CENTER_OUT"));
assert.ok(waveProgress(h10, "RADIAL_OUT") < waveProgress(a01, "RADIAL_OUT"));

const timings = createWaveTimings(layout.seats, 10_000, {
  pattern: "LEFT_TO_RIGHT",
  durationMs: 3_000,
  centerX: 0.5,
  centerY: 0.5,
});
assert.equal(timings.find(({ seatCode }) => seatCode === "A01")?.executeAt, 10_000);
assert.equal(timings.find(({ seatCode }) => seatCode === "A20")?.executeAt, 13_000);
assert.equal(new Set(timings.map(({ executeAt }) => executeAt)).size, 20);

console.log(
  JSON.stringify({
    ok: true,
    patterns: [
      "LEFT_TO_RIGHT",
      "RIGHT_TO_LEFT",
      "CENTER_OUT",
      "RADIAL_OUT",
    ],
    seats: timings.length,
    durationMs: 3_000,
    steps: 20,
  })
);
