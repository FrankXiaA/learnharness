import assert from "node:assert/strict";
import { test } from "node:test";
import type { PluginBackendContext, PluginWriteScope } from "learnharness-plugin-api";
import { activate, submit } from "../src/backend.ts";
import { question, skills } from "../src/bank.ts";
import {
  daysLeft, defaults, diagnostic, missing, orderedReviews, plan, practice, reviewSteps, skillById,
  snapshot, variant, warmup, type Entry, type Snapshot, type Submission,
} from "../src/plan.ts";

const start = new Date(2026, 11, 31, 10).getTime();
const minute = 60_000;
const day = 1_440 * minute;

// Round-trip every row through JSON so snapshots cannot mutate stored data.
function memory() {
  const data = new Map<string, string>();
  const confirmations: string[] = [];
  const files: PluginWriteScope = {
    readText: path => data.get(path),
    replaceText(path, text) { data.set(path, text); },
    readJsonl(path, options) {
      if (options?.confirmDurable) confirmations.push(path);
      return (data.get(path) ?? "").split("\n").filter(Boolean).map(line => JSON.parse(line));
    },
    appendJsonl(path, rows) {
      data.set(path, (data.get(path) ?? "") + rows.map(row => JSON.stringify(row) + "\n").join(""));
    },
    replaceJsonl() { assert.fail("the answer log must remain append-only"); },
  };
  return { files, data, confirmations };
}

function connect(files: PluginWriteScope) {
  const handlers = new Map<string, (input: unknown) => unknown>();
  const signal = new AbortController().signal;
  const ctx: Pick<PluginBackendContext, "storage" | "signal" | "handle" | "registerSessionKind"> = {
    signal,
    storage: { async withWriteScope(write, options) {
      assert.equal(options?.signal, signal);
      return write(files);
    } },
    handle(name, handler) {
      handlers.set(name, handler);
      return () => handlers.delete(name);
    },
    registerSessionKind(kind) {
      assert.equal(kind.id, "tutor");
      return () => {};
    },
  };
  activate(ctx as PluginBackendContext);
  return {
    read: async () => await handlers.get("snapshot")!({}) as Snapshot,
    configure: async (profile: unknown) => await handlers.get("configure")!(profile) as Snapshot,
    answer: async (input: unknown) => await handlers.get("answer")!(input) as { row: Entry; state: Snapshot },
  };
}

function response(n: number, changes: Partial<Submission> = {}): Submission {
  const { skillId = "logs", seed = n, kind = "standard" } = changes;
  return {
    id: "submission-" + String(n).padStart(5, "0"), skillId, seed, kind,
    mode: "diagnostic", elapsedMs: 1_000, hinted: false,
    input: question(skillId, seed, kind).answer, ...changes,
  };
}

test("answers are graded on the backend and durable retries cannot duplicate or rewrite evidence", () => {
  const { files, data, confirmations } = memory();
  const request = response(1);
  const q = question(request.skillId, request.seed, request.kind);
  const first = submit(files, {
    ...request, input: " " + request.input + " ", correct: false, at: 0, stage: 20,
    prompt: "forged", answer: "forged", error: "forged", extra: "private",
  }, start);
  assert.deepEqual(first.row, {
    ...request, version: 1, correct: true, at: start, prompt: q.prompt, explanation: q.explanation, answer: q.answer,
  });
  const original = data.get("attempts.jsonl");
  const retry = submit(files, request, start + day);
  assert.deepEqual(retry.row, first.row);
  assert.equal(retry.state.today.count, 0);
  assert.equal(retry.state.progress.logs!.count, 1);
  assert.deepEqual(confirmations, ["attempts.jsonl", "attempts.jsonl"]);
  for (const changed of [{ input: "" }, { seed: 12 }, { hinted: true }, { mode: "practice" }]) {
    assert.throws(() => submit(files, { ...request, ...changed }, start), /已经保存/);
  }
  assert.equal(data.get("attempts.jsonl"), original);
});

test("malformed input is rejected without writes, while an explicit skip records a knowledge gap", () => {
  const { files, data } = memory();
  const good = response(1);
  for (const bad of [
    { id: "x" }, { id: "../submission-00001" }, { skillId: "__proto__" }, { kind: "auto" },
    { seed: 0 }, { seed: 1.2 }, { seed: 2 ** 31 }, { mode: "exam" }, { elapsedMs: 0 },
    { elapsedMs: day + 1 }, { hinted: 1 }, { input: null }, { input: "x".repeat(513) },
  ]) assert.throws(() => submit(files, { ...good, ...bad }, start), /格式无效/);
  assert.equal(data.size, 0);
  const skipped = submit(files, { ...good, input: "  ", correct: true }, start);
  assert.equal(skipped.row.correct, false);
  assert.equal(skipped.row.error, "暂时不会");
  assert.equal(skipped.state.progress.logs!.level, 0);
  assert.deepEqual(skipped.state.mistakes, [skipped.row]);
  assert.equal(skipped.state.progress.ln!.level, null);
});

test("configuration and partial diagnostics survive reactivation with no assumed skills", async () => {
  const { files, data } = memory();
  const app = connect(files);
  const initial = await app.read();
  assert.deepEqual(initial.remaining, diagnostic);
  assert.ok(Object.values(initial.progress).every(p => p.level === null));
  assert.equal(data.size, 0);
  const profile = { minutes: 45, term: "2028-02-29" };
  await app.configure({ ...profile, ignored: "extra" });
  for (const invalid of [{ minutes: 14 }, { minutes: 721 }, { minutes: 25.5 }, { term: "2027-02-29" }]) {
    await assert.rejects(app.configure({ ...profile, ...invalid }));
  }
  const { row } = await app.answer(response(1));
  await app.answer(response(2, { skillId: "ln", mode: "practice" }));
  const resumed = await connect(files).read();
  assert.deepEqual(resumed.profile, profile);
  assert.deepEqual(resumed.remaining, diagnostic.filter(id => id !== "logs"));
  assert.deepEqual(resumed.history[1], row);
  assert.equal(resumed.progress.logs!.level, 3);
  assert.equal(resumed.progress.ln!.level, 3);
});

test("damaged or newer records stop reads, submissions and configuration without overwriting files", async () => {
  const { files, data } = memory();
  const app = connect(files);
  const { row } = await app.answer(response(1));
  const original = data.get("attempts.jsonl")!;
  const badRows = [{ version: 2 }, { at: null }, { at: -1 }, { at: Number.MAX_SAFE_INTEGER }, { correct: 1 }, { prompt: {} }, { error: [] }];
  for (const bad of ["invalid\n", original + original, ...badRows.map(changes => JSON.stringify({ ...row, ...changes }) + "\n")]) {
    data.set("attempts.jsonl", bad);
    const before = new Map(data);
    await assert.rejects(app.read());
    await assert.rejects(app.answer(response(2)));
    await assert.rejects(app.configure(defaults));
    assert.deepEqual(data, before);
  }
  data.set("attempts.jsonl", original);
  data.set("plan.json", JSON.stringify({ ...defaults, version: 9 }));
  const before = new Map(data);
  await assert.rejects(app.configure(defaults));
  await assert.rejects(app.answer(response(2)));
  assert.deepEqual(data, before);
});

test("a shared skill has one review queue across courses, with short recovery and delayed transfer", () => {
  const { files } = memory();
  assert.ok(["18-661", "18-665"].every(course => skillById.get("logs")!.courses.includes(course)));
  submit(files, response(1), start);
  const { state } = submit(files, response(2, { skillId: "ln", hinted: true }), start + minute);
  assert.equal(state.progress.ln!.level, 2);
  assert.deepEqual(orderedReviews(state).map(s => s.id), ["ln", "logs"]);
  assert.deepEqual(reviewSteps(state, start + 11 * minute), [{ skillId: "ln", kind: "standard" }]);
  assert.deepEqual(plan(state, start + 20 * minute).due.map(s => s.id), ["ln", "logs"]);
  const review = (n: number, offset: number, kind: Submission["kind"] = "standard") =>
    submit(files, response(n, { mode: "review", kind }), start + offset).state;
  review(3, 20 * minute);
  const afterOne = review(4, day);
  assert.deepEqual(reviewSteps(afterOne, start + 3 * day).find(s => s.skillId === "logs"),
    { skillId: "logs", kind: "explain" });
  const afterThree = review(5, 3 * day, "explain");
  assert.deepEqual(reviewSteps(afterThree, start + 7 * day).filter(s => s.skillId === "logs"),
    [{ skillId: "logs", kind: "transfer" }]);
  assert.deepEqual(review(6, 7 * day, "transfer").progress.logs!.retentionDays, [1, 3, 7]);
});

test("daily counters reset at local midnight while bounded history leaves all-time evidence intact", () => {
  const { files } = memory();
  const midnight = new Date(start).setHours(0, 0, 0, 0);
  for (let n = 1; n <= 42; n++) submit(files, response(n, { input: "" }), midnight - 43 + n);
  submit(files, response(43, { mode: "warmup", hinted: true }), midnight);
  const { state } = submit(files, response(44, { mode: "warmup" }), start);
  assert.deepEqual(state.today, { count: 2, independentCorrect: 1, warmup: 2, elapsedMs: 2_000 });
  assert.equal(state.mistakes.length, 40);
  assert.equal(state.mistakes[0]!.seed, 43);
  assert.equal(state.history.length, 30);
  assert.equal(state.history[0]!.seed, 44);
  assert.equal(state.progress.logs!.count, 44);
  assert.equal(state.progress.logs!.level, 3);
});

test("every math foundation gets one diagnostic and equal warmup coverage on a cold start", () => {
  const foundationIds = skills.filter(s => s.track === "math" && s.foundation).map(s => s.id);
  assert.deepEqual(diagnostic, [...foundationIds, "c-basics", "pointers", "linux", "python"]);
  const state = snapshot([], defaults, start);
  for (const [minutes, size] of [[15, 4], [72, 8], [180, 20], [720, 20]] as const) {
    const tasks = warmup({ ...state, profile: { ...defaults, minutes } }, start);
    assert.equal(tasks.length, size);
    assert.ok(tasks.every(t => foundationIds.includes(t.skillId)));
    const counts = foundationIds.map(id => tasks.filter(t => t.skillId === id).length);
    assert.ok(Math.max(...counts) - Math.min(...counts) <= 1);
    assert.equal(new Set(tasks.slice(0, foundationIds.length).map(t => t.skillId)).size, Math.min(size, foundationIds.length));
  }
});

test("warmups adapt to observed gaps, recent math and prior errors while excluding programming", () => {
  const { files } = memory();
  submit(files, response(1, { skillId: "functions", input: "" }), start);
  submit(files, response(2, { skillId: "c-basics", input: "" }), start);
  submit(files, response(3, { skillId: "notation" }), start);
  const { state } = submit(files, response(4, { skillId: "vectors" }), start);
  const tasks = warmup(state, start);
  assert.equal(tasks.length, 20);
  const frequency = (id: string) => tasks.filter(t => t.skillId === id).length;
  assert.equal(tasks[0]!.skillId, "functions");
  assert.ok(frequency("functions") > frequency("notation"));
  assert.ok(frequency("notation") > frequency("logs"));
  assert.ok(frequency("vectors") > 0);
  assert.ok(tasks.every((t, i) => t.skillId !== tasks[i - 1]?.skillId && skillById.get(t.skillId)!.track === "math"));
  const recovered = submit(files, response(5, { skillId: "functions" }), start + 10 * minute).state;
  assert.equal(recovered.progress.functions!.level, 3);
  assert.equal(warmup(recovered, start + 10 * minute)[0]!.skillId, "functions");
  const step = practice("notation")[0]!;
  const next = variant(step, state, 3);
  assert.notEqual(next.q.prompt, state.progress.notation!.last!.prompt);
  assert.deepEqual(next.q, question(step.skillId, next.seed, step.kind));
});

test("due math comes first and warmup answers advance each delayed checkpoint only once", () => {
  const { files } = memory();
  const answer = (n: number, offset: number, changes: Partial<Submission> = {}) =>
    submit(files, response(n, { skillId: "notation", mode: "warmup", ...changes }), start + offset).state;
  answer(1, 0);
  answer(2, day);
  answer(3, 3 * day, { kind: "explain" });
  const ready = answer(4, 7 * day - minute, { skillId: "algebra", input: "" });
  const steps = warmup(ready, start + 7 * day);
  assert.deepEqual(steps[0], { skillId: "notation", kind: "transfer" });
  assert.deepEqual(ready.progress.notation!.retentionDays, [1, 3]);
  const submitted = answer(5, 7 * day, steps[0]);
  assert.equal(plan(submitted, start + 7 * day).due.length, 0);
  const repeated = answer(6, 7 * day + minute);
  assert.deepEqual(repeated.progress.notation!.retentionDays, [1, 3, 7]);
  assert.equal(repeated.progress.notation!.dueAt, start + 14 * day);
});

test("plans respect prerequisites, calendar days, available minutes and a growing review queue", () => {
  const initial = snapshot([], defaults, start);
  assert.equal(daysLeft(defaults, start), 19);
  assert.equal(plan(initial, start).focus.id, "arithmetic");
  const algebra = skillById.get("algebra")!;
  assert.deepEqual(missing(initial, algebra).map(s => s.id), ["arithmetic"]);
  const { files } = memory();
  const { state } = submit(files, response(1, { skillId: "arithmetic" }), start);
  assert.deepEqual(missing(state, algebra), []);
  assert.ok(missing(state, skillById.get("logs")!).length > 0);
  let busy = state;
  for (const [i, skillId] of diagnostic.filter(id => id !== "arithmetic").entries()) {
    busy = submit(files, response(i + 2, { skillId }), start).state;
  }
  assert.deepEqual(busy.remaining, []);
  const crowded = plan(busy, start + day);
  assert.ok(crowded.minutes[4]! > plan(initial, start).minutes[4]!);
  for (const scenario of [initial, state, busy]) {
    for (const minutes of [15, 30, 125, 180, 720]) {
      const schedule = plan({ ...scenario, profile: { ...defaults, minutes } }, start + day);
      assert.equal(schedule.minutes.reduce((x, y) => x + y, 0), minutes);
      assert.ok(schedule.minutes.every(n => Number.isInteger(n) && n > 0));
      for (const skill of [schedule.focus, schedule.coding, schedule.paper]) {
        assert.deepEqual(missing(scenario, skill), []);
        assert.ok(!skill.courses.includes("18-989"));
      }
    }
  }
});
