import assert from "node:assert/strict";
import { createSeatLayout } from "../packages/shared-types/dist/index.js";
import { SeatMap } from "../apps/server/dist/seat-map.js";

const map = new SeatMap(createSeatLayout(15, 20), "test-secret");
assert.equal(map.has("A01"), true);
assert.equal(map.has("A21"), false);
assert.equal(map.normalize("a1"), "A01");

const token = map.tokenFor("A01");
assert.equal(map.verifyToken("A01", token), true);
assert.equal(map.verifyToken("A02", token), false);
assert.equal(map.verifyToken("A01", `${token}x`), false);

assert.equal(map.resolve({ type: "ALL" }).length, 300);
assert.deepEqual(map.resolve({ type: "ROW", row: 0 }).slice(0, 2), [
  "A01",
  "A02",
]);
assert.equal(map.resolve({ type: "ROW", row: 0 }).length, 20);
assert.equal(map.resolve({ type: "COLUMN", column: 0 }).length, 15);
assert.deepEqual(map.resolve({ type: "SEATS", seatCodes: ["a1", "B02"] }), [
  "A01",
  "B02",
]);
assert.equal(
  map.resolve({
    type: "RECT",
    fromRow: 0,
    toRow: 1,
    fromColumn: 0,
    toColumn: 2,
  }).length,
  6
);

console.log(
  JSON.stringify({
    ok: true,
    seats: 300,
    tokenVerified: true,
    targets: { row: 20, column: 15, rectangle: 6 },
  })
);
