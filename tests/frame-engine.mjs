import assert from "node:assert/strict";
import { createSeatLayout } from "../packages/shared-types/dist/index.js";
import { ControlEngine } from "../apps/server/dist/control-engine.js";

const layout = createSeatLayout(15, 20);
const colors = Object.fromEntries(
  layout.seats.map((seat) => [
    seat.code,
    (seat.row + seat.column) % 2 === 0 ? "#FFFFFF" : "#000000",
  ])
);

const engine = new ControlEngine();
const command = engine.issue({
  type: "FRAME",
  participantIds: ["p1", "p2"],
  target: { type: "ALL" },
  targetSeatCodes: layout.seatCodes,
  executeAt: 2_000,
  seatColors: colors,
  now: 1_000,
});

assert.equal(command.seatColors.A01, "#FFFFFF");
assert.equal(command.seatColors.A02, "#000000");
assert.equal(engine.stateForSeat("A01").mode, "SOLID");
assert.equal(engine.stateForSeat("A02").mode, "OFF");
assert.equal(engine.stateForSeat("A01").color, "#FFFFFF");
assert.equal(engine.seatStates(layout.seatCodes).length, 300);

console.log(
  JSON.stringify({
    ok: true,
    seats: 300,
    white: Object.values(colors).filter((color) => color === "#FFFFFF").length,
    black: Object.values(colors).filter((color) => color === "#000000").length,
  })
);
