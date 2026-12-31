import type { PluginBackendContext, PluginWriteScope } from "learnharness-plugin-api";
import { grade, question } from "./bank.ts";
import { nativeSignals } from "./native.ts";
import { studyFacts } from "./facts.ts";
import { defaults, skillById, snapshot, type Entry, type Profile, type Submission } from "./plan.ts";

const events = "attempts.jsonl";
const settings = "plan.json";

function validProfile(value: unknown): value is Profile {
  if (!value || typeof value !== "object") return false;
  const { minutes, term } = value as Profile;
  return Number.isInteger(minutes) && minutes >= 15 && minutes <= 720 &&
    typeof term === "string" && /^20\d\d-\d\d-\d\d$/.test(term) && Number.isFinite(Date.parse(term)) &&
    new Date(term).toISOString().slice(0, 10) === term;
}

function readProfile(files: PluginWriteScope): Profile {
  const raw = files.readText(settings);
  if (raw === undefined) return defaults;
  const value = JSON.parse(raw);
  if (value?.version !== 1 || !validProfile(value)) throw new Error("无法识别计划文件，已保留原文件。");
  return { minutes: value.minutes, term: value.term };
}

function isSubmission(value: unknown): value is Submission {
  if (!value || typeof value !== "object") return false;
  const a = value as Submission;
  return typeof a.id === "string" && /^[a-z0-9-]{12,64}$/i.test(a.id) && skillById.has(a.skillId)
    && Number.isSafeInteger(a.seed) && a.seed >= 1 && a.seed <= 2_147_483_647
    && ["standard", "explain", "transfer"].includes(a.kind)
    && ["diagnostic", "warmup", "practice", "review"].includes(a.mode)
    && Number.isSafeInteger(a.elapsedMs) && a.elapsedMs >= 1 && a.elapsedMs <= 86_400_000
    && typeof a.hinted === "boolean" && typeof a.input === "string" && a.input.length <= 512;
}

function ledger(files: PluginWriteScope, confirmDurable = false): Entry[] {
  const ids = new Set<string>();
  return files.readJsonl(events, { confirmDurable }).map(value => {
    const row = value as Entry;
    if (!isSubmission(value) || ids.has(row.id) || row.version !== 1 || !Number.isSafeInteger(row.at)
      || row.at < 0 || row.at > 8_640_000_000_000_000 || typeof row.correct !== "boolean"
      || typeof row.prompt !== "string" || typeof row.answer !== "string" || typeof row.explanation !== "string"
      || (row.error !== undefined && typeof row.error !== "string")) throw new Error("作答记录版本不兼容或内容损坏，已停止写入。");
    ids.add(row.id);
    return row;
  });
}

export function submit(files: PluginWriteScope, input: unknown, now: number) {
  if (!isSubmission(input)) throw new Error("作答格式无效。");
  const profile = readProfile(files);
  const rows = ledger(files, true);
  const { id, skillId, seed, kind, mode, hinted, elapsedMs } = input;
  const previous = rows.find(a => a.id === id);
  if (previous) {
    if (previous.skillId !== skillId || previous.seed !== seed || previous.kind !== kind || previous.mode !== mode
      || previous.hinted !== hinted || previous.input !== input.input.trim()) throw new Error("这次作答已经保存，请刷新。");
    return { row: previous, state: snapshot(rows, profile, now) };
  }
  // Never trust client-supplied grades, questions, timestamps or review stages.
  const q = question(skillId, seed, kind);
  const response = input.input.trim();
  const correct = response !== "" && grade(q, response);
  const row: Entry = {
    version: 1, id, skillId, seed, kind, mode, hinted, elapsedMs, input: response,
    at: now, prompt: q.prompt, answer: q.answer, explanation: q.explanation, correct,
    ...(!correct ? { error: response ? q.error : "暂时不会" } : {}),
  };
  files.appendJsonl(events, [row]);
  return { row, state: snapshot([...rows, row], profile, now) };
}

const method = `用中文授课，保留英文术语。先确认课程和具体困难，不从学历推断水平。每次只问一个问题，等待独立回答，再逐级提示。讲解后先让学习者复述，再练标准题，最后用一个没有方法提示的陌生情境检查迁移。遇到错误时找出第一个出错的步骤，回到最小先修技能。只用原创练习。不要替学习者解答正式课程作业，也不要声称已修改基础训练的成绩。
18-613 从代码阅读、画内存关系到独立实现、测试和解释调试输出。不要在本机自动运行代码。
18-665 先画区域或写出事件，再逐步检查积分限、密度、代数和数值结果。
18-661 按直觉、纸笔推导、NumPy 实现、改变参数实验、陌生数据迁移的顺序开展。
根据独立作答暴露的薄弱项选择练习内容。学习者举例提到的概念不自动获得更高优先级。`;

export function activate(ctx: PluginBackendContext) {
  const scope = <T>(fn: (files: PluginWriteScope) => T) => ctx.storage.withWriteScope(fn, { signal: ctx.signal });
  ctx.handle("snapshot", () => scope(files => snapshot(ledger(files), readProfile(files), Date.now())));
  // Optional sources are read independently. A library failure must never
  // invalidate a saved answer or hide the rest of the day's plan.
  ctx.handle("study-signals", () => nativeSignals(ctx.learning, Date.now()));
  ctx.handle("daily-queue", async input => {
    if (!ctx.reviewCards) return null;
    if ((input as { prepare?: boolean } | undefined)?.prepare === true) {
      const facts = await scope(files => studyFacts(ledger(files)));
      if (facts.length) await ctx.reviewCards("ensure-study-facts", { facts });
    }
    return ctx.reviewCards("daily-queue", {});
  });
  for (const op of ["reveal-review", "rate-review"] as const) {
    ctx.handle(op, input => {
      if (ctx.reviewCards) return ctx.reviewCards(op, input);
      throw new Error("卡片库不可用，请重新读取今日计划。");
    });
  }
  ctx.handle("answer", value => scope(files => submit(files, value, Date.now())));
  ctx.handle("configure", value => scope(files => {
    if (!validProfile(value)) throw new Error("请填写有效的日期和 15 至 720 分钟的每日时长。");
    readProfile(files);
    const rows = ledger(files);
    const profile = { minutes: value.minutes, term: value.term };
    files.replaceText(settings, JSON.stringify({ version: 1, ...profile }));
    return snapshot(rows, profile, Date.now());
  }));
  // Keep the app's ordinary Teaching and Practice sessions untouched.
  const segments = (...names: string[]) => names.map(segment => ({ segment }));
  const common = segments("system-prompt.md", "shared/10-voice.md", "shared/15-accuracy.md",
    "shared/16-mental-model.md", "shared/17-learning-evidence.md");
  const appendix = segments("shared/20-question-tools.md", "shared/25-confidence.md", "shared/40-formatting.md");
  ctx.registerSessionKind({
    id: "tutor", label: "基础辅导", record: "graph",
    prompts: {
      prober: [...common, ...segments("prober/10-probe-doctrine.md"), ...appendix, { text: method }],
      teacher: [...common, ...segments("teacher/05-method.md", "teacher/10-planning.md",
        "teacher/20-teaching.md", "teacher/30-question-principles.md"), ...appendix, { text: method }],
    },
  });
}
