import assert from "node:assert/strict";
import { createSeatLayout } from "../packages/shared-types/dist/index.js";

const layout = createSeatLayout(15, 20);
assert.equal(layout.rows, 15);
assert.equal(layout.columns, 20);
assert.equal(layout.seatCodes.length, 300);
assert.equal(layout.seatCodes[0], "A01");
assert.equal(layout.seatCodes[19], "A20");
assert.equal(layout.seatCodes[20], "B01");
assert.equal(layout.seatCodes.at(-1), "O20");
assert.equal(new Set(layout.seatCodes).size, 300);

console.log(
  JSON.stringify({
    ok: true,
    seats: layout.seatCodes.length,
    first: layout.seatCodes[0],
    last: layout.seatCodes.at(-1),
  })
);
