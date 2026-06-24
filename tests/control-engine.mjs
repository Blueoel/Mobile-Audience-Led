import assert from "node:assert/strict";
import { ControlEngine, normalizeColor } from "../apps/server/dist/control-engine.js";

assert.equal(normalizeColor("#4f7cff"), "#4F7CFF");
assert.equal(normalizeColor("not-a-color"), null);

const engine = new ControlEngine();
const colorCommand = engine.issue({
  type: "SET_COLOR",
  color: "#4f7cff",
  participantIds: ["p1", "p2", "p3"],
  target: { type: "SEATS", seatCodes: ["A01", "A02", "A03"] },
  targetSeatCodes: ["A01", "A02", "A03"],
  now: 1_000,
  executeAt: 3_000,
});

assert.equal(engine.state.mode, "SOLID");
assert.equal(engine.state.color, "#4F7CFF");
assert.equal(engine.state.executeAt, 3_000);
assert.equal(engine.progress?.targetCount, 3);
assert.equal(engine.progress?.completionRate, 0);

assert.equal(engine.acknowledge(colorCommand.commandId, "p1", -4, 3_100), true);
assert.equal(engine.acknowledge(colorCommand.commandId, "p1", 99, 3_200), true);
assert.equal(engine.progress?.ackedCount, 1);
assert.equal(engine.progress?.completionRate, 33.3);
assert.equal(engine.acknowledge(colorCommand.commandId, "unknown", 0, 3_300), false);

engine.acknowledge(colorCommand.commandId, "p2", 8, 3_400);
engine.acknowledge(colorCommand.commandId, "p3", 15, 3_500);
assert.equal(engine.progress?.completionRate, 100);
assert.equal(engine.progress?.completedAt, 3_500);
assert.equal(engine.progress?.p50LatenessMs, 8);
assert.equal(engine.progress?.p95LatenessMs, 15);
assert.equal(engine.progress?.earlyCount, 1);

const offCommand = engine.issue({
  type: "LIGHT_OFF",
  participantIds: [],
  target: { type: "ALL" },
  targetSeatCodes: ["A01", "A02", "A03"],
  now: 2_000,
  executeAt: 4_000,
});
assert.equal(engine.state.mode, "OFF");
assert.equal(engine.state.color, "#000000");
assert.equal(engine.progress?.completionRate, 100);
assert.equal(engine.progress?.completedAt, 2_000);
assert.equal(engine.state.commandId, offCommand.commandId);
assert.equal(engine.stateForSeat("A02").mode, "OFF");

console.log(
  JSON.stringify({
    ok: true,
    color: "#4F7CFF",
    duplicateAckIgnored: true,
    completionRate: 100,
  })
);
