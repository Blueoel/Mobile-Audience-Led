import assert from "node:assert/strict";
import { ScenarioEngine } from "../apps/server/dist/scenario-engine.js";

const dispatched = [];
const updates = [];
const engine = new ScenarioEngine({
  preparationLeadMs: 10,
  minimumStepGapMs: 20,
  dispatch: (step, executeAt) => dispatched.push({ step, executeAt }),
  onUpdate: (run) => updates.push(run),
});

const scenario = engine.save({
  name: "unit scenario",
  steps: [
    {
      id: "step-1",
      label: "on",
      offsetMs: 0,
      command: { type: "LIGHT_ON" },
    },
    {
      id: "step-2",
      label: "off",
      offsetMs: 30,
      command: { type: "LIGHT_OFF" },
    },
  ],
});

assert.equal(scenario.version, 1);
assert.equal(engine.list().length, 1);
const run = engine.run(scenario.id, { startDelayMs: 300 });
await new Promise((resolve) => setTimeout(resolve, 1_100));
assert.deepEqual(
  dispatched.map(({ step }) => step.command.type),
  ["LIGHT_ON", "LIGHT_OFF"]
);
assert.equal(dispatched[0].executeAt, run.startsAt);
assert.equal(engine.activeRun.status, "COMPLETED");
assert.ok(updates.some(({ status }) => status === "RUNNING"));

const secondRun = engine.run(scenario.id, { startDelayMs: 500 });
const stopped = engine.stop(secondRun.id);
assert.equal(stopped.status, "STOPPED");

assert.throws(
  () =>
    engine.save({
      name: "invalid",
      steps: [
        {
          id: "a",
          label: "a",
          offsetMs: 0,
          command: { type: "LIGHT_ON" },
        },
        {
          id: "b",
          label: "b",
          offsetMs: 10,
          command: { type: "LIGHT_OFF" },
        },
      ],
    }),
  /최소/
);

console.log(
  JSON.stringify({
    ok: true,
    saved: scenario.name,
    dispatched: dispatched.length,
    completed: true,
    stopped: true,
  })
);
