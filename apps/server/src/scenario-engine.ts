import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type {
  Scenario,
  ScenarioRun,
  ScenarioStep,
} from "@mobile-led/shared-types";

interface ScenarioEngineOptions {
  dispatch: (step: ScenarioStep, executeAt: number) => void;
  onUpdate?: (run: ScenarioRun) => void;
  preparationLeadMs?: number;
  minimumStepGapMs?: number;
  storagePath?: string;
}

export class ScenarioEngine {
  readonly #scenarios = new Map<string, Scenario>();
  readonly #timers = new Set<NodeJS.Timeout>();
  readonly #dispatch: ScenarioEngineOptions["dispatch"];
  readonly #onUpdate: NonNullable<ScenarioEngineOptions["onUpdate"]>;
  readonly #preparationLeadMs: number;
  readonly #minimumStepGapMs: number;
  readonly #storagePath?: string;
  #activeRun: ScenarioRun | null = null;

  constructor(options: ScenarioEngineOptions) {
    this.#dispatch = options.dispatch;
    this.#onUpdate = options.onUpdate ?? (() => undefined);
    this.#preparationLeadMs = options.preparationLeadMs ?? 500;
    this.#minimumStepGapMs = options.minimumStepGapMs ?? 1_000;
    this.#storagePath = options.storagePath;
    this.#load();
  }

  list() {
    return [...this.#scenarios.values()]
      .sort((left, right) => right.updatedAt - left.updatedAt)
      .map((scenario) => structuredClone(scenario));
  }

  get activeRun() {
    return this.#activeRun ? structuredClone(this.#activeRun) : null;
  }

  save(input: { id?: string; name: string; steps: ScenarioStep[] }) {
    const name = input.name.trim();
    if (!name) throw new Error("시나리오 이름을 입력해 주세요.");
    if (input.steps.length === 0 || input.steps.length > 50) {
      throw new Error("시나리오는 1개 이상 50개 이하 단계로 구성해야 합니다.");
    }

    const steps = input.steps.map((step, index) => {
      if (!step.label.trim()) {
        throw new Error(`${index + 1}번째 단계 이름을 입력해 주세요.`);
      }
      if (!Number.isFinite(step.offsetMs) || step.offsetMs < 0) {
        throw new Error(`${index + 1}번째 실행 시간은 0 이상이어야 합니다.`);
      }
      if (
        index > 0 &&
        step.offsetMs - (input.steps[index - 1]?.offsetMs ?? 0) <
          this.#minimumStepGapMs
      ) {
        throw new Error(
          `각 단계는 최소 ${this.#minimumStepGapMs / 1_000}초 간격이어야 합니다.`
        );
      }
      return structuredClone({
        ...step,
        id: step.id || randomUUID(),
        label: step.label.trim(),
        offsetMs: Math.round(step.offsetMs),
      });
    });

    const id = input.id || randomUUID();
    const previous = this.#scenarios.get(id);
    const scenario: Scenario = {
      id,
      name,
      version: (previous?.version ?? 0) + 1,
      steps,
      updatedAt: Date.now(),
    };
    this.#scenarios.set(id, scenario);
    this.#persist();
    return structuredClone(scenario);
  }

  run(scenarioId: string, options: { startDelayMs?: number } = {}) {
    const scenario = this.#scenarios.get(scenarioId);
    if (!scenario) throw new Error("저장된 시나리오를 찾을 수 없습니다.");
    if (
      this.#activeRun &&
      ["SCHEDULED", "RUNNING"].includes(this.#activeRun.status)
    ) {
      this.stop(this.#activeRun.id);
    }

    const now = Date.now();
    const startsAt = now + Math.max(300, options.startDelayMs ?? 1_500);
    const run: ScenarioRun = {
      id: randomUUID(),
      scenarioId: scenario.id,
      scenarioName: scenario.name,
      status: "SCHEDULED",
      startsAt,
      currentStepIndex: -1,
      completedSteps: 0,
      totalSteps: scenario.steps.length,
      stoppedAt: null,
      error: null,
    };
    this.#activeRun = run;
    this.#emitUpdate();

    scenario.steps.forEach((step, index) => {
      const executeAt = startsAt + step.offsetMs;
      this.#schedule(
        Math.max(0, executeAt - this.#preparationLeadMs - Date.now()),
        () => {
          if (this.#activeRun?.id !== run.id) return;
          try {
            run.status = "RUNNING";
            run.currentStepIndex = index;
            run.completedSteps = index;
            this.#dispatch(structuredClone(step), executeAt);
            this.#emitUpdate();
          } catch (error) {
            run.status = "FAILED";
            run.error =
              error instanceof Error ? error.message : "단계 실행에 실패했습니다.";
            this.#clearTimers();
            this.#emitUpdate();
          }
        }
      );
    });

    const finalStep = scenario.steps.at(-1);
    const waveTail =
      finalStep?.command.type === "WAVE"
        ? finalStep.command.wave?.durationMs ?? 3_000
        : 0;
    this.#schedule(
      Math.max(
        0,
        startsAt + (finalStep?.offsetMs ?? 0) + waveTail + 700 - Date.now()
      ),
      () => {
        if (this.#activeRun?.id !== run.id || run.status === "FAILED") return;
        run.status = "COMPLETED";
        run.currentStepIndex = scenario.steps.length - 1;
        run.completedSteps = scenario.steps.length;
        this.#emitUpdate();
        this.#clearTimers();
      }
    );

    return structuredClone(run);
  }

  stop(runId: string) {
    if (
      !this.#activeRun ||
      this.#activeRun.id !== runId ||
      !["SCHEDULED", "RUNNING"].includes(this.#activeRun.status)
    ) {
      throw new Error("중지할 실행 중 시나리오가 없습니다.");
    }
    this.#clearTimers();
    this.#activeRun.status = "STOPPED";
    this.#activeRun.stoppedAt = Date.now();
    this.#emitUpdate();
    return structuredClone(this.#activeRun);
  }

  #schedule(delayMs: number, callback: () => void) {
    const timer = setTimeout(() => {
      this.#timers.delete(timer);
      callback();
    }, delayMs);
    timer.unref();
    this.#timers.add(timer);
  }

  #clearTimers() {
    for (const timer of this.#timers) clearTimeout(timer);
    this.#timers.clear();
  }

  #emitUpdate() {
    if (this.#activeRun) this.#onUpdate(structuredClone(this.#activeRun));
  }

  #load() {
    if (!this.#storagePath) return;
    try {
      const scenarios = JSON.parse(
        readFileSync(this.#storagePath, "utf8")
      ) as Scenario[];
      for (const scenario of scenarios) this.#scenarios.set(scenario.id, scenario);
    } catch {
      // The store is created on the first save.
    }
  }

  #persist() {
    if (!this.#storagePath) return;
    mkdirSync(dirname(this.#storagePath), { recursive: true });
    writeFileSync(
      this.#storagePath,
      JSON.stringify([...this.#scenarios.values()], null, 2),
      "utf8"
    );
  }
}
