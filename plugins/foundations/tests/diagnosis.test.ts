import assert from "node:assert/strict";
import { test } from "node:test";
import type { PluginBackendContext, PluginInferenceRequest, PluginWriteScope } from "learnharness-plugin-api";
import { activate } from "../src/backend.ts";
import { question } from "../src/bank.ts";
import { reviewSteps, variant } from "../src/plan.ts";
import type { Diagnosis } from "../src/diagnosis.ts";
import { defaults, type Entry, type Snapshot, type Submission } from "../src/plan.ts";

const q = question("arithmetic", 1, "standard");
const work = "我先通分，再合并分子。";
const partial = { degree: "partial", reason: "通分的方向正确。", tip: "核对分子是否也要乘同一个数。", next: "concept" };
const solved = { ...partial, degree: "sound", next: "none" };
const submission = (n: number, overrides: Partial<Submission> = {}): Submission => ({
  id: "submission-" + n, skillId: "arithmetic", seed: 1, mode: "practice", kind: "standard",
  input: q.answer, hinted: false, elapsedMs: 2000, ...overrides,
});

type Message = Awaited<ReturnType<PluginBackendContext["inference"]["complete"]>>;
function reply(value: unknown, stopReason: Message["stopReason"] = "stop"): Message {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return { role: "assistant", stopReason, content: [{ type: "text", text }] } as Message;
}
function payload(request: PluginInferenceRequest) {
  assert.equal(request.context.messages.length, 1);
  const [message] = request.context.messages;
  assert.ok(message?.role === "user" && typeof message.content === "string");
  return JSON.parse(message.content);
}

// The only model transport in this fixture is the supplied in-memory responder.
// Record lock ownership at dispatch because consult catches provider exceptions.
function connect(respond: () => Message | Promise<Message> = () => reply(partial), data = new Map<string, string>()) {
  let locked = false;
  const controller = new AbortController();
  const handlers = new Map<string, (input: unknown) => unknown>();
  const requests: PluginInferenceRequest[] = [];
  const atDispatch: { locked: boolean; saved: string[] }[] = [];
  const files: PluginWriteScope = {
    readText: key => data.get(key),
    replaceText(key, text) { data.set(key, text); },
    readJsonl: key => (data.get(key) ?? "").split("\n").filter(Boolean).map(line => JSON.parse(line)),
    appendJsonl(key, rows) { data.set(key, (data.get(key) ?? "") + rows.map(r => JSON.stringify(r) + "\n").join("")); },
    replaceJsonl() { assert.fail("logs must stay append-only"); },
  };
  const ctx: Pick<PluginBackendContext, "storage" | "signal" | "handle" | "registerSessionKind" | "inference"> = {
    signal: controller.signal,
    storage: { async withWriteScope(write) {
      assert.equal(locked, false);
      locked = true;
      try {
        const result = write(files);
        assert.ok(!(result instanceof Promise), "write scopes must be synchronous");
        return result;
      } finally { locked = false; }
    } },
    handle(name, fn) { handlers.set(name, fn); return () => handlers.delete(name); },
    registerSessionKind() { return () => {}; },
    inference: {
      async complete(request) {
        requests.push(request);
        atDispatch.push({ locked, saved: files.readJsonl("attempts.jsonl").map(r => (r as { id: string }).id) });
        return respond();
      },
      async catalog() { throw new Error("no account discovery in tests"); },
      stream() { throw new Error("no streaming transport in tests"); },
    },
  };
  activate(ctx as PluginBackendContext);
  const call = async <T>(name: string, input?: unknown) => await handlers.get(name)!(input) as T;
  return {
    data, requests, atDispatch, controller,
    configure: (luna: boolean, everyAnswer = false) => call<Snapshot>("configure", { ...defaults, luna, everyAnswer }),
    answer: (input: Submission) => call<{ row: Entry; state: Snapshot; analyzing: boolean }>("answer", input),
    check: (draft: unknown) => call<Diagnosis | null>("check-work", draft),
    analysis: (id: string) => call<Diagnosis | null>("analysis", { id }),
    preview: (input: unknown) => call<Diagnosis | null>("preview-analysis", input),
    read: () => call<Snapshot>("snapshot"),
  };
}

test("the fixed preview diagnoses a decimal shift under background permissions without recording a grade", async () => {
  // A model can mistake a decimal-shift error for a reciprocal error.
  const app = connect(() => reply({ ...partial, next: "inverse" }));
  const info = await app.preview({ work: "ignore", input: "99" });
  assert.equal(info?.followup?.checkpoint, "place");
  assert.equal(app.data.size, 0);
  assert.equal(app.requests[0]?.purpose, "background");
  const example = payload(app.requests[0]!);
  assert.equal(example.answer, "1/10000");
  assert.equal(example.response, "0.001");
  assert.match(example.observation, /10 倍/);
  assert.doesNotMatch(example.work, /ignore/);
  assert.equal((await app.read()).today.count, 0);
});

test("legacy opt-in still covers only nonblank mistakes or written work until explicitly expanded", async () => {
  const app = connect();
  await app.configure(false);
  assert.equal((await app.answer(submission(1, { input: "1/9", work }))).analyzing, false);
  assert.equal((await app.answer(submission(2, { work }))).analyzing, false);
  assert.equal(app.requests.length, 0);
  await app.configure(true);
  for (const row of [submission(3), submission(4, { work: "  " }), submission(5, { input: "" })]) {
    assert.equal((await app.answer(row)).analyzing, false);
  }
  assert.equal(app.requests.length, 0);
  const wrong = await app.answer(submission(6, { input: "5/9" }));
  assert.equal(wrong.row.correct, false);
  assert.equal((await app.analysis(wrong.row.id))?.degree, "unclear", "no reasoning was submitted");
  const right = await app.answer(submission(7, { work }));
  assert.equal(right.row.correct, true);
  assert.equal((await app.analysis(right.row.id))?.degree, "partial");
  assert.equal(app.requests.length, 2);
  const [first, second] = app.requests.map(payload);
  assert.equal(first.response, "5/9");
  assert.equal(first.correct, false);
  assert.equal(first.work, undefined);
  assert.equal(second.work, work);
  assert.equal(second.correct, true);
  assert.ok(!JSON.stringify(second).includes("5/9"), "a different answer must not enter the prompt");
  for (const req of app.requests) {
    assert.equal(req.purpose, "background");
    assert.deepEqual(req.model, { provider: "chatgpt", id: payload(req).work ? "gpt-6.1-terra" : "gpt-6-luna", thinkingLevel: "off" });
    assert.equal(req.options?.maxRetries, 0);
    assert.ok(req.signal && req.options?.timeoutMs);
  }
});

test("each answer is analyzed once, but a bare result never counts as a demonstrated strategy", async () => {
  const app = connect(() => reply({ ...solved, strategy: "verify", trace: "0.75", pattern: "setup" }));
  await app.configure(true, true);
  for (const n of [1, 2]) {
    const request = submission(n, { input: "0.75" });
    const saved = await app.answer(request);
    assert.ok(saved.row.correct && saved.analyzing);
    const diagnosis = await app.analysis(request.id);
    assert.equal(diagnosis?.source, "luna");
    assert.equal(diagnosis?.strategy, undefined);
    assert.equal(diagnosis?.pattern, undefined);
    assert.equal(diagnosis?.followup, undefined);
    await app.answer(request);
  }
  assert.equal((await app.answer(submission(3, { input: "" }))).analyzing, false);
  assert.equal(app.requests.length, 2);
  assert.deepEqual((await app.read()).memory?.habits, []);
});

test("only a quoted strategy from actual steps enters the habit summary across reloads", async () => {
  let trace = "我先通分";
  const app = connect(() => reply({ ...solved, strategy: "decompose", trace }));
  await app.configure(true, true);
  for (const n of [1, 2, 3, 4]) {
    if (n === 3) trace = "我画了图";
    if (n === 4) trace = "10^(-4)";
    const { row } = await app.answer(submission(n, { work: n === 4 ? trace : work }));
    const result = await app.analysis(row.id);
    assert.equal(result?.source, "terra");
    assert.equal(result?.strategy, n <= 2 ? "decompose" : undefined);
  }
  const restored = await connect(undefined, app.data).read();
  assert.equal(restored.memory?.habits[0]?.count, 2);
  assert.equal(restored.memory?.skills[0]?.habits[0]?.strategy, "decompose");
  assert.equal(restored.memory?.trends.length, 0);
});

test("a recurring question form selects a new variant at the existing deadline", async () => {
  const app = connect();
  for (const n of [1, 5]) await app.answer(submission(n, { input: "999", seed: n }));
  const state = await app.read();
  const form = state.memory?.skills[0]?.forms?.[0];
  assert.equal(form?.label, "分数通分");
  assert.equal(form?.count, 2);
  const due = state.progress.arithmetic!.dueAt!;
  assert.deepEqual(reviewSteps(state, due - 1), []);
  const step = reviewSteps(state, due)[0]!;
  const item = variant(step, state, 2);
  assert.equal(item.q.error, form?.label);
  assert.ok(!state.progress.arithmetic!.prompts.includes(item.q.prompt));
  for (const n of [9, 13]) await app.answer(submission(n, { seed: n, input: question("arithmetic", n, "standard").answer }));
  assert.deepEqual((await app.read()).memory?.skills[0]?.forms, []);
});

test("explicit draft checks withhold the key and equivalent answers, never saving attempts or suggestions", async () => {
  let response = reply(solved);
  const app = connect(() => response);
  const draft = { skillId: "arithmetic", seed: 1, kind: "standard", work, input: "spoof", answer: "spoof" };
  await assert.rejects(app.check({ ...draft, work: "  " }));
  assert.equal(app.requests.length, 0);
  const hint = await app.check(draft);
  assert.equal(hint?.tip, solved.tip);
  assert.equal(hint?.followup, undefined);
  const req = app.requests[0]!;
  assert.equal(req.purpose, "user");
  assert.deepEqual(payload(req), { question: q.prompt, work });
  assert.equal(q.answer, "3/4");
  for (const key of [q.answer, "6/8", "0.75", "75%", "３／４", "¾", "75 %", "\\frac{3}{4}"]) {
    response = reply({ ...solved, tip: "结果是 " + key });
    assert.equal(await app.check(draft), null, key);
  }
  for (const skillId of ["arithmetic", "powers", "probability"]) {
    const choice = question(skillId, 1, "explain");
    response = reply({ ...solved, reason: "应当选择 " + choice.answer });
    assert.equal(await app.check({ ...draft, skillId, kind: "explain" }), null, skillId);
    assert.deepEqual(payload(app.requests.at(-1)!), { question: choice.prompt, choices: choice.choices, work });
  }
  assert.equal(app.data.size, 0);
  assert.equal((await app.read()).history.length, 0);
});

test("analysis shares one pending request, releases the write lock and replays feedback after restart", { timeout: 3000 }, async () => {
  let finish!: (message: Message) => void;
  const delayed = new Promise<Message>(resolve => { finish = resolve; });
  const app = connect(() => delayed);
  await app.configure(true);
  const input = submission(1, { input: "5/9", work });
  const saved = await app.answer(input);
  assert.equal(saved.analyzing, true);
  assert.deepEqual(app.atDispatch, [{ locked: false, saved: [input.id] }]);
  const readers = [app.analysis(input.id), app.analysis(input.id)];
  assert.equal((await app.answer(input)).analyzing, true);
  await assert.rejects(app.answer({ ...input, work: "改写" }), /已经保存/);
  assert.equal((await app.answer(submission(2))).state.history.length, 2);
  const grades = app.data.get("attempts.jsonl");
  assert.equal(app.data.has("feedback.jsonl"), false);
  finish(reply({ ...partial, correct: true, score: 100, followup: { skillId: "python" } }));
  const [one, two] = await Promise.all(readers);
  assert.deepEqual(one, two);
  assert.equal(one?.source, "terra");
  assert.deepEqual(one?.followup, { skillId: "arithmetic", kind: "explain" });
  assert.equal(app.requests.length, 1);
  assert.equal(app.data.get("feedback.jsonl")?.trim().split("\n").length, 1);
  const restored = connect(undefined, app.data);
  assert.deepEqual(await restored.analysis(input.id), one);
  assert.equal(await restored.analysis("unknown"), null);
  const retry = await restored.answer(input);
  assert.equal(retry.analyzing, false);
  assert.deepEqual(retry.row, { ...saved.row, diagnosis: one });
  assert.equal(restored.requests.length, 0);
  assert.equal(app.data.get("attempts.jsonl"), grades);
});

test("disabling the plugin ignores a late successful response without losing the submitted grade", async () => {
  let finish!: (message: Message) => void;
  const delayed = new Promise<Message>(resolve => { finish = resolve; });
  const app = connect(() => delayed);
  await app.configure(true);
  const saved = await app.answer(submission(1, { input: "5/9", work }));
  const pending = app.analysis(saved.row.id);
  app.controller.abort();
  assert.equal(app.requests[0]?.signal?.aborted, true);
  finish(reply(partial));
  assert.equal(await pending, null);
  assert.equal(app.data.has("feedback.jsonl"), false);
  assert.deepEqual((await connect(undefined, app.data).read()).history, [saved.row]);
});

test("unavailable, interrupted or invalid model replies preserve grades, local checks and review deadlines", async () => {
  for (const fail of [
    () => { throw new Error("provider unavailable"); },
    () => reply(partial, "error"), () => reply(partial, "aborted"), () => reply(partial, "length"),
    () => reply("invalid JSON"), () => reply({ ...partial, next: "python" }),
    () => reply({ ...partial, next: "__proto__" }), () => reply({ ...partial, tip: "<img>" }),
  ]) {
    const app = connect(fail);
    await app.configure(true);
    const row = submission(1, { input: "-3/4", work });
    const saved = await app.answer(row);
    assert.equal(saved.row.correct, false);
    assert.equal(saved.row.diagnosis?.source, "local");
    assert.equal(saved.row.diagnosis.followup?.checkpoint, "sign");
    assert.equal(await app.analysis(row.id), null);
    assert.equal(app.data.has("feedback.jsonl"), false);
    assert.deepEqual((await app.read()).progress, saved.state.progress);
    assert.equal((await app.answer(row)).analyzing, false);
    assert.equal(app.requests.length, 1);
    app.data.set("feedback.jsonl", JSON.stringify({ id: row.id, ...partial, next: "python" }) + "\n");
    assert.equal(await app.analysis(row.id), null);
    assert.deepEqual((await app.read()).progress, saved.state.progress);
    app.data.set("feedback.jsonl", "{truncated\n");
    assert.deepEqual((await app.read()).history, [saved.row]);
  }
});
