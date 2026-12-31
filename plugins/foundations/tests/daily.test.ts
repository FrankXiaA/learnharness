import assert from "node:assert/strict";
import { test } from "node:test";
import { skills } from "../src/bank.ts";
import { dailyPlan, type CardQueue } from "../src/daily.ts";
import { studyFacts } from "../src/facts.ts";
import { defaults, diagnostic, snapshot, type Entry } from "../src/plan.ts";

const now = new Date(2026, 11, 30, 10).getTime();
const minute = 60_000;
const ticket = { id: "a", propositionName: "Test", question: "Q", dueAt: now - 1000, isNew: false };
const cards: CardQueue = { ticket, remaining: 1, todayCount: 0, todayMs: 0 };
function attempt(skillId: string, args: Partial<Entry> = {}): Entry {
  return { skillId, id: "attempt-1", at: now, mode: "diagnostic", kind: "standard", correct: true,
    elapsedMs: 2000, version: 1, prompt: "test prompt", answer: "test answer", input: "private input",
    seed: 1, explanation: "explanation", hinted: false, ...args };
}

test("one decision honors the earlier deadline, new cards wait for skill reviews and manual practice counts", () => {
  const state = snapshot([attempt("arithmetic", { mode: "practice", at: now - 21 * minute })], defaults, now);
  const overdue = dailyPlan(state, cards, [], now).next;
  assert.ok(overdue?.type === "skill" && overdue.mode === "review" && overdue.step.skillId === "arithmetic");
  const early = { ...ticket, dueAt: now - 3 * minute };
  assert.equal(dailyPlan(state, { ...cards, ticket: early }, [], now).next?.type, "card");
  assert.equal(dailyPlan(state, { ...cards, ticket: { ...early, isNew: true } }, [], now).next?.type, "skill");
  const after = snapshot([attempt("arithmetic", { mode: "review" })], defaults, now);
  const next = dailyPlan(after, null, [], now);
  assert.ok(next.next?.type === "skill" && next.next.step.skillId === "algebra");
  assert.equal(next.warmLeft, 19);
  assert.equal(next.diagnostics, diagnostic.length - 1);
});

test("new cards interleave with questions and share a time budget without changing grades", () => {
  const state = snapshot([attempt("arithmetic")], { ...defaults, minutes: 15 }, now);
  const fresh = { ...cards, ticket: { ...ticket, isNew: true } };
  assert.equal(dailyPlan(state, fresh, [], now).next?.type, "card");
  assert.equal(dailyPlan(state, { ...fresh, todayCount: 1 }, [], now).next?.type, "skill");
  const over = dailyPlan(state, { ...cards, todayCount: 12, todayMs: 15 * minute - 2000 }, [], now);
  assert.equal(over.next, null);
  assert.equal(over.completed, 13);
  assert.equal(over.timeUp, true);
  assert.equal(state.today.independentCorrect, 1);
  assert.equal(state.progress.algebra!.level, null);
});

test("replaying only the answer ledger resumes, moves through every block and reaches a natural stopping point", () => {
  const rows: Entry[] = [];
  const labels = new Set<string>();
  for (let i = 0; i < 100; i++) {
    const state = snapshot(rows, defaults, now);
    const { next } = dailyPlan(state, null, [], now);
    if (!next) break;
    assert.equal(next.type, "skill");
    labels.add(next.label);
    rows.push(attempt(next.step.skillId, { id: "attempt-" + i, kind: next.step.kind, mode: next.mode }));
  }
  assert.ok(rows.length < 100);
  assert.equal(rows.filter(a => a.mode === "diagnostic").length, diagnostic.length);
  for (const name of ["起点诊断", "数学热身", "纸笔推导", "编程练习"]) assert.ok(labels.has(name));
  const later = now + 20 * minute;
  const next = dailyPlan(snapshot(rows, defaults, later), null, [], later).next;
  assert.ok(next?.type === "skill" && next.mode === "review");
  const tomorrow = now + 86_400_000;
  const restart = dailyPlan(snapshot(rows, defaults, tomorrow), null, [], tomorrow);
  assert.equal(restart.completed, 0);
  assert.equal(restart.diagnostics, 0);
});

test("two consecutive unsupported attempts make one authored fact per skill, never a copy of learner text", () => {
  const errors = skills.map(s => attempt(s.id, { correct: false }));
  const hints = skills.map(s => attempt(s.id, { hinted: true }));
  assert.deepEqual(studyFacts(errors), []);
  const facts = studyFacts([...errors, ...hints, ...errors]);
  assert.equal(facts.length, skills.length);
  assert.equal(new Set(facts.map(f => f.question)).size, skills.length);
  assert.ok(facts.every(f => f.name && f.answer && f.question));
  assert.doesNotMatch(JSON.stringify(facts), /private input|test prompt|test answer/);
  assert.deepEqual(studyFacts([...errors, ...hints, ...skills.map(s => attempt(s.id))]), []);
});
