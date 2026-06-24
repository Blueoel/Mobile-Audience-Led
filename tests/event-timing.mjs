import assert from "node:assert/strict";
import {
  calculateTimeSyncSample,
  formatCountdown,
  getCountdownMs,
  getEventStatus,
  selectClockOffset,
} from "../packages/shared-types/dist/index.js";
import { createEventConfig } from "../apps/server/dist/event-config.js";

const timing = {
  startsAt: 205_000,
  endsAt: 7_405_000,
};

assert.equal(getEventStatus(timing, 0), "READY");
assert.equal(getEventStatus(timing, 205_000), "RUNNING");
assert.equal(getEventStatus(timing, 7_405_000), "ENDED");
assert.equal(getCountdownMs(timing.startsAt, 0), 205_000);
assert.equal(getCountdownMs(timing.startsAt, 300_000), 0);
assert.equal(formatCountdown(205_000), "00:03:25");
assert.equal(formatCountdown(3_661_000), "01:01:01");

const sample = calculateTimeSyncSample({
  clientSentAt: 1_000,
  serverReceivedAt: 1_055,
  serverSentAt: 1_057,
  clientReceivedAt: 1_112,
});
assert.equal(sample.roundTripMs, 110);
assert.equal(sample.offsetMs, 0);
assert.equal(
  selectClockOffset([
    { offsetMs: 12, roundTripMs: 90 },
    { offsetMs: 4, roundTripMs: 30 },
    { offsetMs: 6, roundTripMs: 40 },
    { offsetMs: 5, roundTripMs: 35 },
    { offsetMs: -20, roundTripMs: 200 },
  ]),
  5
);

const originalDelay = process.env.EVENT_START_DELAY_MS;
const originalDuration = process.env.EVENT_DURATION_MS;
const originalStartAt = process.env.EVENT_START_AT;

delete process.env.EVENT_START_AT;
process.env.EVENT_START_DELAY_MS = "205000";
process.env.EVENT_DURATION_MS = "7200000";
const event = createEventConfig(1_000);
assert.equal(event.startsAt, 206_000);
assert.equal(event.endsAt, 7_406_000);

if (originalDelay === undefined) delete process.env.EVENT_START_DELAY_MS;
else process.env.EVENT_START_DELAY_MS = originalDelay;
if (originalDuration === undefined) delete process.env.EVENT_DURATION_MS;
else process.env.EVENT_DURATION_MS = originalDuration;
if (originalStartAt === undefined) delete process.env.EVENT_START_AT;
else process.env.EVENT_START_AT = originalStartAt;

console.log(
  JSON.stringify({
    ok: true,
    countdown: formatCountdown(205_000),
    phases: ["READY", "RUNNING", "ENDED"],
  })
);
