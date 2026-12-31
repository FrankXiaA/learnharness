import assert from "node:assert/strict";
import { test } from "node:test";
import type { PluginBackendContext } from "learnharness-plugin-api";
import { nativeSignals } from "../src/native.ts";
import { skills } from "../src/bank.ts";

type Learning = Pick<PluginBackendContext["learning"], "listSessions" | "getSession">;
type Session = NonNullable<ReturnType<Learning["getSession"]>>;
type Message = Session["messages"][number];
type Fields = Record<string, unknown>;
const now = Date.UTC(2027, 0, 1);
const day = 86_400_000;
let serial = 0;
function message(data: Fields) {
  return { id: "m" + ++serial, timestamp: now - 5000 + serial, ...data } as Message;
}
const call = (name: string, args: Fields, id = name) => ({ type: "toolCall", id, name, arguments: args });
const assistant = (...content: Fields[]) => message({ role: "assistant", stopReason: "toolUse", content });
const result = (name: string, details: unknown = null, overrides: Fields = {}) => message({
  role: "toolResult", toolName: name, toolCallId: name, details, isError: false, content: [], ...overrides,
});
const opening = (id: string) => message({ role: "user", content: [{ type: "text", text: `【基础训练 · ${id}】` }] });
const work = (problemCallId = "problem") => message({
  role: "custom", customType: "practice-thinking", details: { problemCallId, text: "private reasoning" },
});
const solved = { outcome: "solved", rung: null, missClass: null, retest: false, verdict: "private feedback" };
const pose = (statement = "How does pointer dereference work?") =>
  [assistant(call("problem", { statement, mode: "recall", modelSolution: "private solution" })), result("problem")];
const close = (args: Fields = {}) => [assistant(call("conclude", { ...solved, ...args })), result("conclude")];
function quiz(question: string, answer: Fields = {}, tool = "quiz", args: Fields = {}) {
  return [assistant(call(tool, { question, ...args })), result(tool, {
    kind: "quiz", questionText: question, answers: [{ label: "private choice", index: 1 }],
    correct: true, correctIndices: [1], dontKnow: false, ...answer,
  })];
}

function session(messages: Message[], kind: Session["kind"] = "teach", id = "s"): Session {
  const date = new Date(now).toISOString();
  return { id, title: "条件概率", createdAt: date, updatedAt: date, kind, messages };
}

function mock(...sessions: Session[]): Learning {
  return {
    listSessions: () => sessions.map(({ id, title, createdAt, updatedAt, kind, messages }) => ({
      id, title, createdAt, updatedAt, kind: kind ?? "teach", messageCount: messages.length,
      phase: "teach", busy: false, compacting: false, pendingProblem: false, pendingQuestion: false,
    })),
    getSession: id => sessions.find(s => s.id === id) ?? null,
  };
}
const practice = (...messages: Message[]) => nativeSignals(mock(session(messages, "practice")), now);

test("a saved check is recognition, including when a call ID recurs, and never copies transcript text", () => {
  const first = quiz("如何通分？", {}, "quiz", { type: "check" });
  const miss = quiz("What is the dot product?", { correct: false, correctIndices: [2] });
  const unknown = quiz("这个命令有什么用？", { dontKnow: true, correct: false, answers: [] }, "probe", { nodeId: "n1" });
  const chat = session([...first, ...miss, ...unknown]);
  chat.tree = { nodes: [{ id: "n1", title: "GDB 断点与调试" }], edges: [], version: 1 };
  delete chat.kind;
  const before = JSON.stringify(chat);
  const rows = nativeSignals(mock(chat, chat), now);
  assert.deepEqual(rows, [first, miss, unknown].map((pair, i) => ({
    id: "native:s:" + pair[1]!.id, at: pair[1]!.timestamp, source: "quiz", hinted: true,
    correct: i === 0, skillId: ["arithmetic", "vectors", "debugging"][i],
  })));
  assert.deepEqual(nativeSignals(mock(chat), now), rows);
  assert.equal(JSON.stringify(chat), before);
  assert.deepEqual(nativeSignals(mock(), now), []);
});

test("predictions, bad grades, skips, tool failures and topic guesses are excluded", () => {
  const q = "求条件概率";
  const rows = nativeSignals(mock(session([
    ...quiz(q, { questionType: "predict" }), ...quiz(q, {}, "quiz", { type: "predict" }),
    ...quiz(q, { dismissed: true }), ...quiz(q, { correct: "true" }), ...quiz(q, { answers: [] }),
    ...quiz(q, { correctIndices: [2] }), ...quiz(q, { kind: "ask" }), ...quiz(q, {}, "explain"),
    ...quiz("Linux 的 log 文件如何打开？"), ...quiz("条件概率与向量内积"),
    assistant(call("quiz", {})), result("quiz", { kind: "quiz", correct: true }, { isError: true }),
    assistant(call("quiz", {})), assistant(call("quiz", {}), call("quiz", {})),
    ...quiz(q).slice(1),
  ])), now);
  assert.deepEqual(rows, []);
});

test("the generated handoff scopes a first assessment, never unrelated follow-ups", () => {
  for (const skill of skills) {
    const rows = nativeSignals(mock(session([
      opening(skill.id), ...quiz("猜一猜", { questionType: "predict" }), ...quiz("选出正确项"), ...quiz("无关问题"),
    ], "foundations:tutor")), now);
    assert.deepEqual(rows.map(r => r.skillId), [skill.id]);
  }
  assert.equal(practice(opening("powers"), ...pose("计算 2³"), work(), ...close())[0]?.skillId, "powers");
  assert.deepEqual(practice(opening("powers"), ...pose("求条件概率"), work(), ...close()), []);
  assert.deepEqual(practice(opening("unknown"), ...pose("计算 2³"), work(), ...close()), []);
});

test("only an acknowledged independent solve with a submitted attempt is independent", () => {
  const standalone = practice(...pose(), work(), ...close());
  assert.deepEqual(standalone.map(({ source, skillId, correct, hinted }) => ({ source, skillId, correct, hinted })), [
    { source: "practice", skillId: "pointers", correct: true, hinted: false },
  ]);
  assert.ok(!JSON.stringify(standalone).includes("private"));
  for (const args of [{ rung: "R0" }, { outcome: "solvedWithHints" }, { missClass: "cue" }, { retest: true }, { rung: undefined }]) {
    assert.equal(practice(...pose(), work(), ...close(args))[0]?.hinted, true);
  }
  assert.equal(practice(...pose(), work(), work(), ...close())[0]?.hinted, true);
  assert.equal(practice(...pose(), work(), ...close({ outcome: "surrendered" }))[0]?.correct, false);
  assert.deepEqual(practice(...pose(), ...close()), []);
  assert.deepEqual(practice(...pose(), work("wrong"), ...close()), []);
  assert.deepEqual(practice(...pose(), work(), ...close({ outcome: "movedOn" })), []);
  assert.deepEqual(practice(...pose(), work(), ...close({ outcome: "dismissed" })), []);
  assert.deepEqual(practice(...pose(), work(), message({
    role: "custom", customType: "problem-dismissed", details: { problemCallId: "problem" },
  }), ...close()), []);
  assert.deepEqual(practice(...pose(), work(), assistant(call("conclude", solved))), []);
  assert.deepEqual(practice(...pose(), work(), assistant(call("conclude", solved)), result("conclude", null, { isError: true })), []);
  assert.deepEqual(practice(assistant(call("problem", { statement: "指针" })), work(), ...close()), []);
});

test("same-batch conclude and re-pose follow authored order even with reversed acknowledgements", () => {
  const rows = practice(
    ...pose(), work(), assistant(call("conclude", solved), call("problem", { statement: "求条件概率" })),
    result("problem"), result("conclude"), work(), ...close({ outcome: "surrendered" }),
  );
  assert.deepEqual(rows.map(r => [r.skillId, r.correct]), [["pointers", true], ["probability", false]]);
});

test("bounded and resilient native reads exclude stale, future, busy, plugin and unparseable sessions", () => {
  const source = Array.from({ length: 40 }, (_, i) => {
    const record = session(quiz("解方程"), "teach", "s" + i);
    record.updatedAt = new Date(now - i * day).toISOString();
    return record;
  });
  const dated = (at: number) => quiz("解方程").map(m => ({ ...m, timestamp: at }));
  source[1]!.messages = [...dated(now + 1), ...dated(now - 91 * day)];
  const api = mock(...source.reverse());
  const reads: string[] = [];
  const rows = nativeSignals({
    listSessions: () => [
      ...api.listSessions(), ...["busy", "compacting", "other", "stale"].map(id => ({
        ...api.listSessions().at(-1)!, id, busy: id === "busy", compacting: id === "compacting",
        updatedAt: new Date(now - (id === "stale" ? 91 * day : 0)).toISOString(),
        kind: id === "other" ? "other:plugin" as const : "teach" as const,
      })),
    ],
    getSession(id) {
      reads.push(id);
      if (id === "s0") throw new Error("unreadable");
      return api.getSession(id);
    },
  }, now);
  assert.deepEqual(reads, Array.from({ length: 32 }, (_, i) => "s" + i));
  assert.equal(rows.length, 30);
  assert.deepEqual(rows, [...rows].sort((a, b) => a.at - b.at));
  assert.deepEqual(nativeSignals({ ...api, listSessions() { throw new Error("unavailable"); } }, now), []);
});
