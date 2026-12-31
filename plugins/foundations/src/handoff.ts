import type { PluginFrontendContext } from "learnharness-plugin-api";
import type { Skill } from "./bank.ts";
import { exerciseMath } from "./exercise-math.ts";
import type { Entry, Evidence } from "./plan.ts";
import { patternLabels, strategyLabels, type SkillMemory } from "./memory.ts";

type StudyMode = "tutor" | "practice";

/** Only the selected skill goes into the editable draft. The learner's raw
 * answers, the solution key and unrelated history stay in the local ledger. */
export function studyDraft(mode: StudyMode, skill: Skill, progress?: Evidence, mistake?: Entry, memory?: SkillMemory): string {
  const lines = [`【基础训练 · ${skill.id}】${skill.title}（${skill.courses.join("、")}）`];
  if (progress && progress.independent > 0 && progress.accuracy !== null) {
    lines.push(`我已独立作答 ${progress.independent} 次，近期正确率为 ${Math.round(progress.accuracy * 100)}%。`);
  }
  const item = mistake ?? progress?.last;
  if (memory?.skillId === skill.id) {
    const habit = memory.habits[0], issue = memory.trends[0];
    const form = memory.forms?.[0];
    if (form) lines.push("「" + form.label + "」题型近期答错过 " + form.count + " 次，请换一个题面复测。");
    if (habit) lines.push("我常用「" + strategyLabels[habit.strategy] + "」。先让我自己尝试，必要时再换一种方法。");
    if (issue) lines.push("近期「" + patternLabels[issue.pattern] + "」有过 " + issue.count + " 次疑点，请用新情境验证是否还会出错。");
  }
  if (item?.skillId === skill.id && (!item.correct || item.hinted)) {
    const result = item.correct ? "看过提示才答对" : item.hinted ? "看过提示也没答对" : "没答对";
    lines.push(`这道题我${result}。\n\n${exerciseMath(skill, item.prompt, true)}`);
    if (!item.correct && item.error && item.input) lines.push(`请帮我判断问题是否出在「${item.error}」。`);
  }
  lines.push(mode === "tutor"
    ? "请用中文辅导我，每次只问一个问题。先听我说思路，找出最早卡住的步骤，再用一道新题检查我能否独立完成。"
    : "请用中文出一道考查同一技能的新题，先让我独立作答。收到我的答案后再判定结果，并如实记录提示等级。没给过提示时请留空（rung = null）。");
  return lines.join("\n");
}

export function openStudySession(ctx: PluginFrontendContext, mode: StudyMode, skill: Skill, progress?: Evidence, mistake?: Entry, memory?: SkillMemory) {
  ctx.app.openDraft?.(mode === "tutor" ? "foundations:tutor" : "practice", studyDraft(mode, skill, progress, mistake, memory));
}
