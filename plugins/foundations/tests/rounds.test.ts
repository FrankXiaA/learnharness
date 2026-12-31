import assert from "node:assert/strict";
import { test } from "node:test";
import type { PluginBackendContext } from "learnharness-plugin-api";
import { liveRounds, observeRounds, type NativeAnswer } from "../src/rounds.ts";
import type { Session } from "../src/native.ts";

type Msg = Session["messages"][number];
type Event = Parameters<Parameters<PluginBackendContext["events"]["on"]>[0]>[0];
let sequence = 0;
function message(value: object): Msg {
  return { id: "msg_" + ++sequence, timestamp: 10_000 + sequence, ...value } as Msg;
}
const user = (content: unknown) => message({ role: "user", content });
const say = (text: string) => message({ role: "assistant", stopReason: "stop", content: [{ type: "text", text }] });
const tool = (name: string, args: object, id = name) => ({ type: "toolCall", name, arguments: args, id });
const pose = (...content: object[]) => message({ role: "assistant", stopReason: "toolUse", content });
const ack = (name: string, details: unknown = {}, callId = name, isError = false) =>
  message({ role: "toolResult", toolName: name, toolCallId: callId, isError, details, content: [] });
const quiz = "如何通分？";
const response = (id = "quiz", extra: object = {}) => ack("quiz", {
  kind: "quiz", questionText: quiz, correct: false, correctIndices: [2], answers: [{ index: 1, label: "只加分子" }],
  explanation: "hidden solution", thinking: "我只加了分子", ...extra,
}, id);
const work = (text: string, id = "problem") =>
  message({ role: "custom", customType: "practice-thinking", details: { text, problemCallId: id } });

function host(kind: Session["kind"] = "teach", ...messages: Msg[]) {
  const chat: Session = { id: "chat", title: "无关标题", kind, messages, createdAt: "", updatedAt: "" };
  let on!: (e: Event) => void;
  const seen: NativeAnswer[] = [];
  const controller = new AbortController();
  const config = { enabled: true, deleted: false };
  const ctx = {
    signal: controller.signal,
    events: { on(listener: typeof on) { on = listener; return () => {}; } },
    learning: { getSession(id: string) { return id === chat.id && !config.deleted ? chat : null; } },
  } as PluginBackendContext;
  observeRounds(ctx, () => config.enabled, async row => { seen.push(row); });
  const event = async (type: "turn-started" | "turn-settled" | "record-changed") => {
    await on({ type, chatId: chat.id });
  };
  async function run(...added: Msg[]) {
    await event("turn-started");
    chat.messages.push(...added);
    await event("turn-settled");
  }
  return { seen, chat, event, run, config, ctx, controller };
}

test("only this turn's learner text and its immediately preceding question leave a teaching session", async () => {
  const h = host("foundations:tutor");
  await h.run(user("【基础训练 · powers】帮我判断负指数"), say("old lesson\n\n10 的负指数怎么算？"));
  assert.deepEqual(h.seen, []);
  const reply = user("我先改成倒数，再把小数点移一位。");
  await h.run(reply, say("unrelated feedback"));
  assert.deepEqual(h.seen, [{
    id: "native:chat:" + reply.id, sessionId: "chat", messageId: reply.id, at: reply.timestamp,
    prompt: "10 的负指数怎么算？", skillId: "powers", source: "tutor",
    work: "我先改成倒数，再把小数点移一位。", correct: null, hinted: false,
  }]);
  const q = host("teach", user("study"), pose(tool("send_to_user", { message: "请解方程，x 是多少？" })), ack("send_to_user"));
  await q.run(user("x=2"));
  assert.equal(q.seen[0]?.source, "teach");
  assert.equal(q.seen[0]?.skillId, "algebra");
});

test("reviewing or retrying a turn never resends it, and an opt-in cannot import old text", async () => {
  const h = host("teach", user("旧课"), say("什么是向量内积？"), user("我算成 5"), say(quiz));
  await h.event("turn-settled");
  await h.event("record-changed");
  await h.run();
  await h.run(say(quiz));
  h.config.enabled = false;
  await h.event("turn-started");
  h.config.enabled = true;
  h.chat.messages.push(user("我先找分母"), say(quiz));
  await h.event("turn-settled");
  await h.event("turn-started");
  h.chat.messages.push(user("我算出是 3"), say(quiz));
  h.config.enabled = false;
  await h.event("turn-settled");
  h.config.enabled = true;
  await h.run();
  assert.deepEqual(h.seen, []);
  await h.run(user("我先通分"));
  await h.event("turn-settled");
  await h.run();
  assert.equal(h.seen.length, 1);
  assert.deepEqual(liveRounds(h.ctx.learning, h.seen), h.seen);
  h.config.deleted = true;
  assert.deepEqual(liveRounds(h.ctx.learning, h.seen), []);
  h.config.deleted = false;
  h.chat.messages.pop();
  assert.deepEqual(liveRounds(h.ctx.learning, h.seen), []);
});

test("ambiguous, social, unbound, synthetic, attached and sensitive messages stay private", async () => {
  for (const item of [
    user("谢谢！"), user("请帮我再出 1 题"), user("我算出 3，见 https://example.org"), user("我计算了 password=123"),
    user([{ type: "text", text: "我认为等于 3" }, { type: "image", data: "blob" }]), user("1".repeat(1201)),
    message({ role: "custom", customType: "practice-next" }),
  ]) {
    const h = host("teach", user("study"), say(quiz));
    await h.run(item);
    assert.deepEqual(h.seen, []);
  }
  for (const prose of ["求解方程与向量内积？", "你怎么样？", "先通分。"]) {
    const h = host("teach", user("study"), say(prose));
    await h.run(user("我认为等于 3"));
    assert.deepEqual(h.seen, []);
  }
  const h = host("other:plugin", user("study"), say(quiz));
  await h.run(user("我先通分"));
  assert.deepEqual(h.seen, []);
  assert.doesNotThrow(() => observeRounds({} as PluginBackendContext, () => true, async () => {}));
});

test("quiz responses are paired with their call, never a solution, an old occurrence or a guessed grade", async () => {
  const item = () => pose(tool("quiz", { question: quiz }));
  const h = host("teach", user("start"), item(), response(), item());
  await h.run(response());
  assert.equal(h.seen.length, 1);
  assert.equal(h.seen[0]?.correct, false);
  assert.equal(h.seen[0]?.hinted, true);
  assert.equal(h.seen[0]?.work, "只加分子\n我只加了分子");
  assert.equal(h.seen[0]?.reasoning, "我只加了分子");
  assert.ok(!JSON.stringify(h.seen).includes("hidden"));
  for (const bad of [{ dismissed: true }, { dontKnow: true }, { correct: true }, { images: { answer: [{}] } }]) {
    await h.run(item());
    await h.run(response("quiz", bad));
  }
  await h.run(item());
  await h.run(response("wrong-call"));
  assert.equal(h.seen.length, 1);
  await h.run(pose(tool("recall", { question: quiz, correctAnswer: "hidden" })));
  await h.run(ack("recall", { kind: "explain", questionText: quiz, text: "先找最小公倍数", committed: "hidden" }));
  assert.equal(h.seen[1]?.correct, null);
  assert.equal(h.seen[1]?.work, "先找最小公倍数");
  assert.equal(h.seen[1]?.reasoning, undefined);
  await h.run(pose(tool("quiz", { question: quiz, type: "predict" })));
  await h.run(response("quiz", { questionType: "predict", thinking: undefined }));
  assert.equal(h.seen[2]?.correct, null);
  assert.equal(h.seen[2]?.hinted, true);
  assert.equal(h.seen[2]?.reasoning, "");
  assert.equal(h.seen[2]?.work, "只加分子");
});

test("parallel quizzes only accept save-only results for an observed batch", async () => {
  const h = host("teach", user("start"));
  await h.run(pose(tool("quiz", { question: quiz }, "a"), tool("quiz", { question: quiz }, "b")));
  h.chat.messages.push(response("a"));
  await h.event("record-changed");
  await h.event("record-changed");
  await h.run(response("b"));
  assert.equal(h.seen.length, 2);
  assert.notEqual(h.seen[0]?.id, h.seen[1]?.id);
});

test("Practice links each new submission to its acknowledged pose, leaving open reasoning ungraded", async () => {
  const h = host("practice", user("start"),
    pose(tool("problem", { statement: "求条件概率", modelSolution: "hidden" })), ack("problem"));
  await h.run(work("我先画图"), say("试着想想分母"));
  await h.run(work("我得到 1/3"), pose(tool("conclude", {
    outcome: "solvedWithHints", rung: "R1", retest: false, missClass: null, verdict: "hidden",
  })), ack("conclude"));
  await h.run(work("未绑定的文本"));
  assert.deepEqual(h.seen.map(r => [r.work, r.correct, r.hinted]), [["我先画图", null, false], ["我得到 1/3", true, true]]);
  assert.ok(!JSON.stringify(h.seen).includes("hidden"));
  const failed = host("practice", pose(tool("problem", { statement: quiz })), ack("problem", {}, "problem", true));
  await failed.run(work("我先通分"));
  assert.deepEqual(failed.seen, []);
});

test("invalidated scope and rewritten transcripts cannot authorize a callback", async () => {
  const replacement = host("teach", user("first"));
  await replacement.run(pose(tool("quiz", { question: quiz })));
  replacement.chat.messages.push(say(quiz), user("我算出 1"));
  await replacement.event("record-changed");
  assert.deepEqual(replacement.seen, []);
  const h = host("teach", user("first"), say(quiz));
  await h.event("turn-started");
  h.chat.messages[0] = user("replacement");
  h.chat.messages.push(user("我先通分"), say(quiz));
  await h.event("turn-settled");
  h.controller.abort();
  await h.run(user("我算出 1/2"));
  assert.deepEqual(h.seen, []);
});
