import assert from "node:assert/strict";
import { test } from "node:test";
import { dailyPlan } from "../src/daily.ts";
import type { NativeSignal } from "../src/native.ts";
import { defaults, snapshot, type Entry } from "../src/plan.ts";

const start = new Date(2027, 0, 1, 10).getTime();
const day = 86_400_000;
const miss: NativeSignal = {
  id: "quiz-1", skillId: "arithmetic", source: "quiz", at: start, correct: false, hinted: true,
};
const recognized = { ...miss, id: "quiz-2", at: start + 1, correct: true };
const solved: NativeSignal = {
  ...recognized, id: "practice-1", source: "practice", hinted: false,
};

test("repeat quiz misses make one repair, cleared by the next local assessment", () => {
  const now = start + 1000;
  const signals = [miss, miss, { ...miss, id: "quiz-3", at: start - 1 }, recognized];
  const before = dailyPlan(snapshot([], defaults, now), null, signals, now);
  assert.equal(before.repairs, 1);
  assert.ok(before.next?.type === "skill" && before.next.mode === "review");
  assert.deepEqual(before.next.step, { skillId: miss.skillId, kind: "standard" });
  const review: Entry = {
    id: "local-review", version: 1, skillId: miss.skillId, at: now, mode: "review", kind: "standard",
    seed: 1, input: "2", prompt: "1+1", answer: "2", explanation: "", elapsedMs: 500, correct: true, hinted: false,
  };
  const after = dailyPlan(snapshot([review], defaults, now), null, signals, now);
  assert.equal(after.repairs, 0);
  assert.ok(after.next?.type === "skill" && after.next.step.skillId !== miss.skillId);
});

test("recognition cannot replace a diagnostic, and a hinted solve calls for an independent retest", () => {
  const state = snapshot([], defaults, recognized.at);
  const initial = structuredClone(state);
  assert.deepEqual(dailyPlan(state, null, [recognized], recognized.at), dailyPlan(state, null, [], recognized.at));
  const guided = dailyPlan(state, null, [{ ...solved, hinted: true }], solved.at);
  assert.equal(guided.repairs, 1);
  assert.ok(guided.next?.type === "skill" && guided.next.mode === "review");
  assert.deepEqual(guided.next.step, { skillId: solved.skillId, kind: "standard" });
  assert.deepEqual(state, initial);
});

test("a later independent Practice solve schedules transfer after 24 hours without awarding mastery", () => {
  const at = solved.at + day;
  const signals = [solved, miss];
  const early = dailyPlan(snapshot([], defaults, at - 1), null, signals, at - 1);
  assert.equal(early.repairs, 0);
  assert.ok(early.next?.type === "skill" && early.next.step.skillId !== solved.skillId);
  const state = snapshot([], defaults, at);
  const due = dailyPlan(state, null, signals, at);
  assert.ok(due.next?.type === "skill" && due.next.mode === "review");
  assert.deepEqual(due.next.step, { skillId: solved.skillId, kind: "transfer" });
  assert.equal(state.progress[solved.skillId]!.level, null);
  assert.equal(state.today.count, 0);
});
