import assert from "node:assert/strict";
import { test } from "node:test";
import { summarize, type Attempt } from "../src/schedule.ts";

const minute = 60_000;
const day = 1_440 * minute;
const start = Date.UTC(2026, 11, 31, 10);

function answer(offset: number, extra: Partial<Attempt> = {}): Attempt {
  return {
    skillId: "logs", at: start + offset, prompt: "log₂ 8", kind: "standard", correct: true,
    hinted: false, elapsedMs: 2000, mode: "practice", input: "3", seed: 1, ...extra,
  };
}

test("an untested skill is distinct from an unsuccessful diagnostic or a hinted success", () => {
  const unknown = summarize([], true);
  assert.equal(unknown.level, null);
  assert.equal(unknown.dueAt, null);
  assert.equal(unknown.accuracy, null);
  assert.deepEqual(JSON.parse(JSON.stringify(unknown)), unknown);
  const wrong = summarize([answer(0, { mode: "diagnostic", correct: false })], true);
  assert.equal(wrong.level, 0);
  assert.equal(wrong.accuracy, 0);
  assert.equal(wrong.dueAt, start + 10 * minute);
  assert.equal(summarize([answer(0, { kind: "explain" })], true).level, 1);
  const helped = summarize([answer(0, { hinted: true })], true);
  assert.equal(helped.level, 2);
  assert.equal(helped.independent, 0);
  assert.equal(helped.accuracy, null);
  assert.equal(helped.distinct, 0);
  assert.equal(summarize([answer(0)], true).level, 3);
});

test("checkpoints are elapsed milestones from learning, then increasingly spaced reviews", () => {
  const history = [answer(0, { mode: "diagnostic" })];
  const milestones = [1, 3, 7, 14, 30, 60, 120, 240, 480, 845];
  const targets = [20 * minute, ...milestones.map(n => n * day)];
  for (const [index, target] of targets.entries()) {
    const progress = summarize(history, true);
    assert.equal(progress.stage, index + 1);
    assert.equal(progress.dueAt, start + target);
    assert.deepEqual(progress.retentionDays, milestones.slice(0, Math.max(0, index - 1)));
    history.push(answer(target, { mode: "review" }));
  }
});

test("early practice does not advance, defer or duplicate a review", () => {
  const attempts = [answer(0), answer(20 * minute - 1, { mode: "review" })];
  assert.equal(summarize(attempts, true).dueAt, start + 20 * minute);
  attempts.push(answer(21 * minute), answer(day - 1));
  assert.equal(summarize(attempts, true).dueAt, start + day);
  attempts.push(answer(day, { mode: "warmup" }), answer(day), answer(day + 1));
  const p = summarize(attempts, true);
  assert.equal(p.dueAt, start + 3 * day);
  assert.deepEqual(p.retentionDays, [1]);
  assert.equal(p.distinct, 1);
  assert.equal(p.baselineMs, null);
});

test("a missed short review can be skipped, overdue milestones cannot be crammed", () => {
  const nextDay = summarize([answer(0), answer(day)], true);
  assert.deepEqual(nextDay.retentionDays, [1]);
  assert.equal(nextDay.dueAt, start + 3 * day);
  const lateShort = summarize([answer(0), answer(day - minute)], true);
  assert.deepEqual(lateShort.retentionDays, []);
  assert.equal(lateShort.dueAt, start + 1.5 * day - minute);
  const overdue = summarize([answer(0), answer(30 * day), answer(30 * day + minute)], true);
  assert.deepEqual(overdue.retentionDays, [1]);
  assert.equal(overdue.dueAt, start + 31 * day);
});

function practice(count: number): Attempt[] {
  return Array.from({ length: count }, (_, i) => answer(i * 1_000, {
    prompt: String(i), kind: i === 0 ? "explain" : i === 1 ? "transfer" : "standard",
    elapsedMs: i < 7 ? 4_000 : 2_000,
  }));
}

test("foundations require 30 distinct independent successes, explanation, transfer and personal speed", () => {
  const passed = summarize(practice(30), true);
  assert.equal(passed.level, 4);
  assert.equal(passed.baselineMs, 4_000);
  assert.equal(passed.recentMs, 2_000);
  assert.equal(passed.speedMet, true);
  assert.equal(summarize(practice(29), true).level, 3);
  assert.equal(summarize(practice(5), false).level, 4);
  for (const kind of ["explain", "transfer"]) {
    const incomplete = practice(30).map(a => a.kind === kind ? { ...a, kind: "standard" as const } : a);
    assert.equal(summarize(incomplete, true).level, 3);
  }
  const slow = practice(30);
  for (const a of slow.slice(-3)) a.elapsedMs = 7_000;
  assert.equal(summarize(slow, true).level, 3);
  const quicker = slow.slice(-5).map(a => ({ ...a, at: a.at + day, elapsedMs: 1_000 }));
  const improved = summarize([...slow, ...quicker], true);
  assert.equal(improved.baselineMs, 4_000);
  assert.equal(improved.recentMs, 1_000);
  assert.equal(improved.distinct, 30);
  assert.equal(improved.level, 4);
  const noTimes = practice(30).map(a => ({ ...a, elapsedMs: 0 }));
  assert.equal(summarize(noTimes, true).level, 3);
});

test("accuracy uses exactly the last twenty unhinted responses, 19 of 20 is sufficient", () => {
  const records = practice(30);
  records.push(answer(day, { hinted: true }));
  const recover = practice(18).map(a => ({ ...a, at: a.at + 2 * day }));
  const miss = answer(day + minute, { correct: false });
  const oneMiss = summarize([...records, miss, ...recover], true);
  assert.equal(oneMiss.independent, 49);
  assert.equal(oneMiss.accuracy, 0.95);
  assert.equal(oneMiss.level, 4);
  const twoMisses = summarize([...records, miss, miss, ...recover], true);
  assert.equal(twoMisses.accuracy, 0.9);
  assert.equal(twoMisses.level, 3);
});

test("L5 requires due transfer at day 7 or later and can be lost on a hint or error", () => {
  const history = [...practice(30), answer(day), answer(3 * day, { kind: "transfer" })];
  history.push(answer(7 * day - 1, { kind: "transfer" }), answer(7 * day));
  assert.equal(summarize(history, true).level, 4);
  history.push(answer(14 * day, { kind: "transfer" }));
  assert.equal(summarize(history, true).level, 5);
  for (const lapse of [{ hinted: true }, { correct: false }]) {
    const attempts = [...history, answer(15 * day, lapse)];
    const lost = summarize(attempts, true);
    assert.equal(lost.level, lapse.hinted ? 2 : 0);
    assert.equal(lost.stage, 0);
    assert.equal(lost.dueAt, start + 15 * day + 10 * minute);
    assert.equal(lost.delayedTransfer, false);
    assert.deepEqual(lost.retentionDays, []);
    attempts.push(answer(15 * day + 9 * minute));
    assert.equal(summarize(attempts, true).stage, 0);
    assert.equal(summarize(attempts, true).level, lost.level);
    attempts.push(answer(15 * day + 10 * minute));
    const restarted = summarize(attempts, true);
    assert.equal(restarted.stage, 1);
    assert.equal(restarted.dueAt, start + 15 * day + 30 * minute);
    assert.equal(restarted.level, 3);
  }
});
