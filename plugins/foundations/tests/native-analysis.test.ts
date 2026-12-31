import assert from "node:assert/strict";
import { test } from "node:test";
import type { PluginBackendContext, PluginInferenceRequest, PluginWriteScope } from "learnharness-plugin-api";
import { activate } from "../src/backend.ts";
import type { StudyGraph } from "../src/graph.ts";
import type { Session } from "../src/native.ts";
import { defaults, type Snapshot } from "../src/plan.ts";

type Message = Session["messages"][number];
type Listener = Parameters<PluginBackendContext["events"]["on"]>[0];
type Reply = Awaited<ReturnType<PluginBackendContext["inference"]["complete"]>>;
const trace = "我先列式，再把小数点向左移一位";
const question = (i: number) => "负指数练习 " + i + "，10 的负 " + (i + 2) + " 次方是多少？";

function harness() {
  const data = new Map<string, string>();
  const files: PluginWriteScope = {
    readText: key => data.get(key),
    replaceText(key, value) { data.set(key, value); },
    readJsonl: key => (data.get(key) ?? "").split("\n").filter(Boolean).map(s => JSON.parse(s)),
    appendJsonl(key, rows) { data.set(key, (data.get(key) ?? "") + rows.map(r => JSON.stringify(r) + "\n").join("")); },
    replaceJsonl() { assert.fail("no history rewrite expected"); },
  };
  const handlers = new Map<string, (input: unknown) => unknown>();
  const requests: PluginInferenceRequest[] = [];
  const batches: { facts: { skillId: string; question: string; answer: string }[] }[] = [];
  const notifications: unknown[] = [];
  const time = Date.now() - 60_000;
  const message = (id: string, body: object): Message => ({ id, timestamp: time + i * 1000, ...body }) as Message;
  let i = 0;
  const ask = () => message("pose-" + i, {
    role: "assistant", stopReason: "toolUse", content: [{
      type: "toolCall", name: "quiz", id: "q" + i, arguments: { question: question(i), type: "check" },
    }],
  });
  const session: Session = {
    id: "lesson", title: "private-title", kind: "teach", createdAt: new Date(time).toISOString(), updatedAt: new Date().toISOString(),
    messages: [message("intro", { role: "user", content: "private-first-message" }), ask()],
  };
  let removed = false;
  let listener!: Listener;
  const ctx: Pick<PluginBackendContext, "storage" | "signal" | "handle" | "registerSessionKind" |
    "inference" | "events" | "reviewCards" | "learning"> = {
    signal: new AbortController().signal,
    storage: { async withWriteScope(write) { return write(files); } },
    handle(key, handler) { handlers.set(key, handler); return () => handlers.delete(key); },
    registerSessionKind: () => () => {},
    learning: {
      directory: "",
      getSession: id => id === session.id && !removed ? structuredClone(session) : null,
      listSessions: () => [],
      readGraphFile() { throw new Error("no raw graph access"); },
      graph: () => ({
        propositions: [{ id: "p", name: "负指数", statement: "非零数的负整数次幂可以写成倒数。",
          aliases: [], createdAt: "2026-01-01", provenance: [] }],
        nodes: [], chains: [], edges: [], logicalEdges: [], impLinks: [], clusters: [],
        sessions: {}, fileSources: {}, nodeSessions: {},
      }),
    },
    events: {
      on(fn) { listener = fn; return () => {}; },
      emit(name, value) { notifications.push([name, value]); },
    },
    async reviewCards(op, input) {
      if (op === "ensure-study-facts") batches.push(structuredClone(input) as typeof batches[number]);
      return null;
    },
    inference: {
      async complete(request) {
        requests.push(request);
        const feedback = {
          degree: "partial", strategy: "model", pattern: "place", trace,
          reason: "private-feedback", tip: "private-tip", next: "none", correct: true,
        };
        return { role: "assistant", stopReason: "stop", content: [{ type: "text", text: JSON.stringify(feedback) }] } as Reply;
      },
      async catalog() { throw new Error("offline"); },
      stream() { throw new Error("offline"); },
    },
  };
  activate(ctx as PluginBackendContext);
  const call = async <T>(name: string, input?: unknown) => await handlers.get(name)!(input) as T;
  const event = async (type: "turn-started" | "turn-settled") => { await listener({ type, chatId: session.id }); };
  async function answer(author = true) {
    await event("turn-started");
    const row = message("answer-" + i, {
      role: "toolResult", toolName: "quiz", toolCallId: "q" + i, isError: false, content: [],
      details: {
        kind: "quiz", questionType: "check", questionText: question(i), correctIndices: [2], correct: false,
        answers: [{ index: 1, label: author ? "选项-" + i : trace }], explanation: "private-key",
        ...(author && { thinking: trace + "（手写-" + i + "）" }),
      },
    });
    i++;
    session.messages.push(row, ask());
    await event("turn-settled");
    await event("turn-settled"); // Duplicate notifications must not trigger another request.
  }
  return {
    configure: (sessions: boolean, luna = true) => call("configure", { ...defaults, luna, everyAnswer: true, sessions }),
    graph: () => call<StudyGraph>("graph-evidence"),
    state: () => call<Snapshot>("snapshot"),
    prepare: () => call("daily-queue", { prepare: true }),
    drop: () => { removed = true; },
    answer, requests, batches, data, notifications,
  };
}

test("two new native responses drive the knowledge graph and one focused review card without copying the conversation", async () => {
  const h = harness();
  await h.answer(); // Disabled by default.
  await h.configure(false);
  await h.answer();
  await h.configure(true, false);
  await h.answer();
  assert.equal(h.requests.length, 0);
  await h.configure(true);
  await h.answer();
  assert.equal(h.requests.length, 1);
  const first = await h.graph();
  assert.equal(first.memory.skills[0]?.total, 1);
  assert.deepEqual(first.memory.habits, []);
  assert.deepEqual(first.memory.trends, []);
  await h.prepare();
  assert.equal(h.batches.length, 0);

  await h.answer();
  assert.equal(h.requests.length, 2);
  for (const [n, req] of h.requests.entries()) {
    assert.equal(req.purpose, "background");
    assert.equal(req.model.provider, "chatgpt");
    assert.equal(req.model.id, "gpt-6.1-terra");
    assert.equal(req.context.messages.length, 1);
    const prompt = req.context.messages[0];
    assert.ok(prompt?.role === "user" && typeof prompt.content === "string");
    assert.deepEqual(JSON.parse(prompt.content), {
      question: question(n + 3), work: "选项-" + (n + 3) + "\n" + trace + "（手写-" + (n + 3) + "）", correct: false,
    });
  }
  const graph = await h.graph();
  assert.equal(graph.nodes[0]?.skillId, "powers");
  const skill = graph.memory.skills[0]!;
  assert.equal(skill.skillId, graph.nodes[0]?.skillId);
  assert.equal(skill.total, 2);
  assert.equal(skill.misses, 2, "the model cannot reverse a saved native grade");
  assert.equal(skill.independentCorrect, 0);
  assert.deepEqual(skill.trends.map(t => [t.pattern, t.count]), [["place", 2]]);
  assert.deepEqual(graph.memory.habits.map(t => [t.strategy, t.count]), [["model", 2]]);
  assert.equal((await h.state()).today.count, 0, "no duplicate Foundations attempts");
  await h.prepare();
  assert.equal(h.batches.length, 1);
  assert.deepEqual(h.batches[0]?.facts.map(f => f.skillId), ["pattern-place"]);
  assert.match(h.batches[0]!.facts[0]!.question, /小数点/);
  assert.equal(h.data.has("attempts.jsonl"), false);
  assert.equal(h.data.get("round-tags.jsonl")?.trim().split("\n").length, 2);
  const projected = JSON.stringify([[...h.data], h.batches, graph, h.notifications]);
  assert.doesNotMatch(projected, /private-|我先列式|手写-|选项-|负指数练习/);

  await h.configure(false);
  await h.answer();
  assert.equal(h.requests.length, 2);
  h.drop();
  const after = await h.graph();
  assert.equal(after.nodes[0]?.skillId, "powers", "the original proposition is unchanged");
  assert.deepEqual(after.memory, { skills: [], trends: [], habits: [] });
  await h.prepare();
  assert.equal(h.batches.length, 1, "removed evidence cannot produce another card");
  assert.equal(h.requests.length, 2, "reading summaries never replays learner responses");
});

test("copied choice labels cannot establish a habit even when the model quotes them verbatim", async () => {
  const h = harness();
  await h.configure(true);
  await h.answer(false);
  await h.answer(false);
  assert.deepEqual(h.requests.map(r => r.model.id), ["gpt-6-luna", "gpt-6-luna"]);
  const graph = await h.graph();
  assert.equal(graph.memory.skills[0]?.total, 2);
  assert.deepEqual(graph.memory.habits, []);
  assert.deepEqual(graph.memory.trends, []);
  await h.prepare();
  assert.deepEqual(h.batches, []);
});
