import assert from "node:assert/strict";
import { SessionStore } from "../apps/server/dist/session-store.js";

const store = new SessionStore({
  staleAfterMs: 25_000,
  offlineAfterMs: 40_000,
});

const joined = store.join({
  participantId: "participant-1",
  eventId: "launch-2026",
  seatCode: "A01",
  socketId: "socket-1",
  now: 1_000,
});

assert.equal(joined.reconnected, false);
assert.equal(store.summaries("launch-2026", 1_000)[0]?.status, "online");
assert.equal(store.summaries("launch-2026", 26_001)[0]?.status, "stale");

assert.equal(store.disconnect("socket-1", 30_000), true);
assert.equal(store.summaries("launch-2026", 69_999)[0]?.status, "stale");
assert.equal(store.summaries("launch-2026", 70_000)[0]?.status, "offline");

const rejoined = store.join({
  participantId: "participant-1",
  eventId: "launch-2026",
  seatCode: "A01",
  socketId: "socket-2",
  now: 71_000,
});

assert.equal(rejoined.reconnected, true);
assert.equal(store.summaries("launch-2026", 71_000)[0]?.status, "online");
assert.equal(store.summaries("launch-2026", 71_000)[0]?.reconnectCount, 1);

console.log(
  JSON.stringify({
    ok: true,
    states: ["online", "stale", "offline", "online"],
    reconnectCount: 1,
  })
);
