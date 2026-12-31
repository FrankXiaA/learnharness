import assert from "node:assert/strict";
import { test } from "node:test";
import { grade, question } from "../src/bank.ts";
import { dailyPlan, type CardQueue } from "../src/daily.ts";
import { comparison } from "../src/diagnosis.ts";
import { defaults, missing, questionFor, skillById, snapshot, variant, type Entry, type Step } from "../src/plan.ts";
import { summarize } from "../src/schedule.ts";

const now = +new Date(2027, 0, 2, 12);
const minute = 60_000;
const place: Step = { skillId: "powers", kind: "standard", checkpoint: "place" };
const sign: Step = { skillId: "arithmetic", kind: "standard", checkpoint: "sign" };
const inverse: Step = { ...sign, checkpoint: "inverse" };
const cards: CardQueue = {
  ticket: { id: "card", question: "Q", propositionName: "P", dueAt: now - 1, isNew: true },
  remaining: 1, todayCount: 0, todayMs: 0,
};

function answer(skillId: string, overrides: Partial<Entry> = {}): Entry {
  return { id: skillId, skillId, mode: "diagnostic", seed: 1, kind: "standard", at: now, version: 1,
    prompt: "题目", answer: "1", explanation: "解析", input: "1", correct: true, hinted: false, elapsedMs: 1500, ...overrides };
}

function suggested(skillId: string, followup: Step): Entry {
  return answer(skillId, { correct: false, diagnosis: { source: "luna", degree: "partial", reason: "原因", tip: "建议", followup } });
}

test("a tenfold error schedules a fresh place-value question after due work and before new cards", () => {
  const q = question("powers", 118, "standard");
  assert.equal(q.answer, "1/10000");
  const input = "0.001";
  const wrong = answer("powers", { ...q, input, correct: grade(q, input), seed: 118, diagnosis: comparison(q, input) });
  const state = snapshot([wrong], defaults, now);
  const plan = dailyPlan(state, cards, [], now);
  assert.equal(plan.corrections, 1);
  assert.ok(plan.next?.type === "skill" && plan.next.mode === "correction");
  assert.deepEqual(plan.next.step, place);
  assert.equal(questionFor(place, 1).prompt, q.prompt);
  const retry = variant(plan.next.step, state, 1);
  assert.notEqual(retry.q.prompt, q.prompt);
  assert.deepEqual(retry.q, questionFor(place, retry.seed));
  assert.equal(dailyPlan(state, { ...cards, ticket: { ...cards.ticket!, isNew: false } }, [], now).next?.type, "card");
  const due = dailyPlan(state, cards, [], now + 10 * minute);
  assert.ok(due.next?.type === "skill" && due.next.mode === "review");
  assert.equal(due.corrections, 0);
  assert.equal(dailyPlan(state, { ...cards, todayMs: defaults.minutes * minute }, [], now).next, null);
  assert.throws(() => questionFor({ ...place, skillId: "arithmetic" }, 1));
});

test("a checkpoint uses time and history but never clears a full assessment or moves the review clock", () => {
  const row = answer("powers", { ...place, mode: "correction", ...questionFor(place, 1), input: "0.0001", work: "连续除四次" });
  const initial = snapshot([row], defaults, now);
  assert.deepEqual(initial.history, [row]);
  assert.equal(initial.today.count, 1);
  assert.equal(initial.today.elapsedMs, row.elapsedMs);
  assert.equal(initial.progress.powers!.count, 0);
  assert.equal(initial.progress.powers!.level, null);
  assert.equal(initial.progress.powers!.dueAt, null);
  assert.ok(initial.remaining.includes("powers"));
  assert.ok(missing(initial, skillById.get("logs")!).some(s => s.id === "powers"));
  const blank = dailyPlan(snapshot([], defaults, now), null, [], now);
  const current = dailyPlan(initial, null, [], now);
  assert.equal(current.diagnostics, blank.diagnostics);
  assert.equal(current.warmLeft, blank.warmLeft);
  assert.equal(dailyPlan(initial, null, [{ id: "quiz", skillId: "powers", source: "quiz", at: now - 1,
    correct: false, hinted: false }], now).repairs, 1);

  const prior = answer("powers", { at: now - 21 * minute });
  for (const correct of [true, false]) {
    const check = { ...row, correct };
    assert.deepEqual(summarize([prior, check], true), summarize([prior], true));
    const state = snapshot([prior, check], defaults, now);
    assert.equal(state.progress.powers!.dueAt, now - minute);
    assert.equal(state.progress.powers!.count, 1);
  }
});

test("the latest unanswered suggestion per target wins even beyond the history window and at tied times", () => {
  const rows = [suggested("matrices", sign), suggested("probability", place), suggested("algebra", inverse)];
  for (let n = 0; n < 32; n++) rows.push(answer("python", { id: "other-" + n }));
  const plan = () => dailyPlan(snapshot(rows, defaults, now), null, [], now);
  const first = plan();
  assert.equal(first.corrections, 2);
  assert.ok(first.next?.type === "skill" && first.next.mode === "correction");
  assert.deepEqual(first.next.step, inverse);
  // Even if a correction carries its own diagnosis it must not start a chain.
  rows.push({ ...suggested("arithmetic", sign), ...inverse, mode: "correction" });
  const second = plan();
  assert.equal(second.corrections, 1);
  assert.ok(second.next?.type === "skill");
  assert.deepEqual(second.next.step, place);
  rows.push(answer("powers", { mode: "practice" }));
  assert.equal(plan().corrections, 0);
});

test("normal follow-ups use the bank, and a later attempt on the original skill supersedes a diagnosis", () => {
  const step: Step = { skillId: "algebra", kind: "explain" };
  const source = suggested("functions", step);
  const plan = dailyPlan(snapshot([source], defaults, now), null, [], now);
  assert.ok(plan.next?.type === "skill" && plan.next.mode === "correction");
  assert.deepEqual(questionFor(plan.next.step, 5), question("algebra", 5, "explain"));
  const newer = answer("functions", { id: "next", mode: "practice" });
  assert.equal(dailyPlan(snapshot([source, newer], defaults, now), null, [], now).corrections, 0);
  const answered = answer("algebra", { ...step, mode: "correction" });
  const state = snapshot([source, answered], defaults, now);
  assert.equal(state.progress.algebra!.count, 1);
  assert.equal(dailyPlan(state, null, [], now).corrections, 0);
});
