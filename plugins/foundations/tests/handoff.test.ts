import assert from "node:assert/strict";
import { test } from "node:test";
import type { PluginFrontendContext } from "learnharness-plugin-api";
import { openStudySession, studyDraft } from "../src/handoff.ts";
import { defaults, skillById, snapshot, type Entry } from "../src/plan.ts";

const skill = skillById.get("arithmetic")!;
const mistake: Entry = {
  id: "sample-wrong", version: 1, skillId: skill.id, kind: "standard", mode: "practice",
  at: 1, seed: 1, elapsedMs: 5000, prompt: "哪一步需要通分？", error: "异分母相加",
  correct: false, hinted: false, input: "私人笔记", answer: "答案", explanation: "解题步骤",
};

test("tutor draft uses the selected mistake and excludes raw answers, solutions and other skills", () => {
  const later = { ...mistake, id: "latest", at: 2, correct: true, prompt: "另一道题" };
  const progress = snapshot([mistake, later], defaults, 3).progress[skill.id]!;
  const text = studyDraft("tutor", skill, progress, mistake);
  assert.ok(text.startsWith("【基础训练 · arithmetic】分数与比例"));
  assert.match(text, /独立作答 2 次，近期正确率为 50%/);
  assert.match(text, /哪一步需要通分？/);
  assert.match(text, /异分母相加/);
  assert.doesNotMatch(text, /私人笔记|答案|解题步骤|另一道题/);
  assert.doesNotMatch(studyDraft("tutor", skill, progress), /通分|异分母/);
  assert.doesNotMatch(studyDraft("tutor", skill, undefined, { ...mistake, skillId: "algebra" }), /通分|异分母/);
});

test("practice asks for a new graded problem and preserves the distinction between hinted and independent work", () => {
  const progress = snapshot([{ ...mistake, hinted: true, correct: true }], defaults, 3).progress[skill.id]!;
  const calls: [string, string][] = [];
  const ctx = { app: { openDraft: (kind: string, text: string) => { calls.push([kind, text]); } } } as PluginFrontendContext;
  openStudySession(ctx, "practice", skill, progress);
  openStudySession(ctx, "tutor", skill);
  assert.deepEqual(calls.map(([kind]) => kind), ["practice", "foundations:tutor"]);
  assert.match(calls[0]![1], /^【基础训练 · arithmetic】/);
  assert.match(calls[0]![1], /看过提示才答对/);
  assert.match(calls[0]![1], /独立作答.*判定结果.*rung.*null/);
  assert.doesNotMatch(calls[0]![1], /异分母|正确率|私人笔记/);
  assert.doesNotMatch(calls[1]![1], /正确率|通分/);
});
