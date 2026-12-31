import assert from "node:assert/strict";
import { test } from "node:test";
import { dailyPlan } from "../src/daily.ts";
import { studyFacts } from "../src/facts.ts";
import { exactPattern, isPattern, isStrategy, memoryFor, practiceFor, type Observation } from "../src/memory.ts";
import { defaults, snapshot, type Entry } from "../src/plan.ts";

const now = new Date(2027, 0, 1, 12).getTime();
const day = 86_400_000;
const local = (n: number, extra: Partial<Entry> = {}): Entry => ({
  id: "submission-" + n, skillId: "powers", at: now - 100 + n, version: 1, mode: "practice",
  kind: "standard", seed: 118, elapsedMs: 1500, prompt: "10^(−4) = ?", answer: "1/10000",
  explanation: "private explanation", input: "0.001", work: "private reasoning", correct: false, hinted: false, ...extra,
});
const clean = (n: number) => local(n, { correct: true, input: "0.0001" });
const native = (n: number, extra: Partial<Observation> = {}): Observation => ({
  id: "native:session:" + n, skillId: "algebra", at: now - 100 + n, correct: false, hinted: false, ...extra,
});
const replay = (rows: Entry[], external: Observation[] = []) =>
  memoryFor(rows, snapshot(rows, defaults, now), external, now);

test("an exact recurring numerical discrepancy wins over a conflicting guess and activates one targeted card", () => {
  const guess = { source: "luna", degree: "partial", reason: "private guess", tip: "private tip", pattern: "inverse" } as const;
  const a = local(1, { diagnosis: guess }), b = local(2, { diagnosis: guess });
  assert.equal(replay([a]).trends.length, 0);
  const memory = replay([a, b, local(3)]);
  assert.equal(memory.trends.length, 1);
  assert.equal(memory.trends[0]?.pattern, "place");
  assert.equal(memory.trends[0]?.count, 3);
  assert.equal(memory.skills[0]?.misses, 3);
  assert.deepEqual(studyFacts([a, b], memory.trends).map(f => f.skillId), ["pattern-place"]);
  assert.doesNotMatch(JSON.stringify(memory), /private|0\.001|1\/10000/);
  assert.equal(exactPattern("2/3", "3/2"), "inverse");
  assert.equal(exactPattern("3", "-3"), "sign");
  assert.equal(exactPattern("1/10000", "1e-4"), undefined);
  assert.equal(exactPattern("1/10000", "unknown"), undefined);
  assert.equal(replay([1, 2].map(n => local(n, { skillId: "c-basics" }))).trends.length, 0);
});

test("two consecutive independent successes retire a recurring issue without erasing earlier mistakes", () => {
  const rows = [local(1), local(2), clean(3), { ...clean(4), hinted: true }, clean(5)];
  assert.equal(replay(rows).trends[0]?.count, 2);
  const recovered = [...rows, clean(6)];
  const memory = replay(recovered);
  assert.equal(memory.trends.length, 0);
  assert.equal(memory.skills[0]?.independentCorrect, 3);
  assert.equal(memory.skills[0]?.hinted, 1);
  assert.equal(memory.skills[0]?.misses, 2);
  assert.equal(studyFacts(recovered, memory.trends).length, 0);
  assert.equal(replay([...recovered, local(7)]).trends.length, 0);
  assert.equal(replay([...recovered, local(7), local(8)]).trends[0]?.count, 2);
});

test("native extracts contribute once per id, distinguish unknown correctness and never alter the skill clock", () => {
  const state = snapshot([], defaults, now);
  const a = native(1, { pattern: "setup" });
  const b = native(2, { pattern: "setup", hinted: true });
  const c = native(3, { correct: null, strategy: "derive" });
  const d = native(4, { correct: true });
  const memory = memoryFor([], state, [d, b, a, a, c, b], now);
  const algebra = memory.skills.find(item => item.skillId === "algebra")!;
  assert.equal(algebra.total, 4);
  assert.equal(algebra.misses, 2);
  assert.equal(algebra.hinted, 1);
  assert.equal(algebra.independentCorrect, 1);
  assert.equal(algebra.lastAt, d.at);
  assert.equal(algebra.dueAt, null);
  assert.equal(algebra.trends[0]?.count, 2);
  assert.equal(state.progress.algebra!.level, null);
  assert.equal(state.today.count, 0);
  assert.equal(replay([local(1), local(1)]).skills[0]?.total, 1);
});

test("a duplicate native extract cannot replace local evidence and unknown skills cannot introduce habits", () => {
  const row = local(1);
  const shadow = native(2, { id: row.id, correct: true, skillId: row.skillId, strategy: "trace" });
  const unknown = [3, 4].map(n => native(n, { skillId: "__proto__", strategy: "trace" }));
  const memory = replay([row], [shadow, ...unknown]);
  assert.equal(memory.skills.length, 1);
  assert.equal(memory.skills[0]?.total, 1);
  assert.equal(memory.skills[0]?.misses, 1);
  assert.equal(memory.habits.length, 0);
});

test("strategies aggregate across skills but repeated mistakes require matching skills", () => {
  const diagnosis = { source: "terra", degree: "partial", reason: "private", tip: "private", strategy: "verify" } as const;
  const row = local(1, { diagnosis });
  const crossSkill = native(2, { strategy: "verify", pattern: "place" });
  const memory = replay([row], [crossSkill]);
  assert.equal(memory.habits[0]?.strategy, "verify");
  assert.equal(memory.habits[0]?.count, 2);
  assert.equal(memory.habits[0]?.lastAt, crossSkill.at);
  assert.equal(memory.trends.length, 0);
  assert.ok(memory.skills.every(s => s.habits.length === 0));
  for (const value of ["__proto__", "constructor", null, "unknown"]) {
    assert.equal(isPattern(value), false);
    assert.equal(isStrategy(value), false);
  }
});

test("future events, skips and isolated checkpoints cannot create trends, and old observations age out", () => {
  const rows = [local(1), local(2, { input: "" }), local(3, { mode: "correction", checkpoint: "place" })];
  assert.equal(replay(rows).skills[0]?.total, 1);
  const cutoff = now - 90 * day;
  const events = [cutoff - 1, cutoff, now + 1].map((at, n) => native(n, { at, pattern: "setup", strategy: "model" }));
  const memory = replay(rows, events);
  assert.equal(memory.trends.length, 0);
  assert.equal(memory.habits.length, 0);
  assert.equal(memory.skills.find(s => s.skillId === "algebra")?.total, 2);
  const fresh = replay(rows, [...events, native(4, { pattern: "setup", strategy: "model" })]);
  assert.equal(fresh.trends[0]?.count, 2);
  assert.equal(fresh.habits[0]?.count, 2);
});

test("per-skill and cross-skill windows bound active patterns independently of lifetime counts", () => {
  const observations = [native(1, { strategy: "model", pattern: "setup" }), native(2, { strategy: "model", pattern: "setup" })];
  for (let i = 3; i <= 13; i++) observations.push(native(i));
  const memory = replay([], observations);
  assert.equal(memory.trends.length, 0);
  assert.equal(memory.skills[0]?.total, 13);
  assert.equal(memory.skills[0]?.habits.length, 0);
  assert.equal(memory.habits[0]?.count, 2);
  for (let i = 14; i <= 41; i++) observations.push(native(i, { skillId: "powers" }));
  assert.equal(replay([], observations).habits.length, 0);
});

test("a prerequisite drill targets the earlier skill without fabricating an answer for it", () => {
  const followup = { skillId: "arithmetic", kind: "standard" } as const;
  const diagnosis = { source: "luna", degree: "partial", reason: "private", tip: "private", followup, pattern: "concept" } as const;
  const rows = [1, 2].map(n => local(n, { skillId: "algebra", input: "4", answer: "3", diagnosis }));
  const state = snapshot(rows, defaults, now);
  const memory = memoryFor(rows, state, [], now);
  assert.equal(memory.skills.find(s => s.skillId === "algebra")?.total, 2);
  assert.equal(memory.skills.find(s => s.skillId === "arithmetic")?.total ?? 0, 0);
  const next = dailyPlan(state, null, [], now).next;
  assert.ok(next?.type === "skill");
  assert.equal(next.step.skillId, "arithmetic");
  assert.equal(practiceFor({ skillId: "algebra", pattern: "concept", count: 2, lastAt: now }).kind, "explain");
  assert.equal(practiceFor({ skillId: "algebra", pattern: "setup", count: 2, lastAt: now }).kind, "transfer");
});
