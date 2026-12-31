import { numericComparison, question, skills, type Kind } from "./bank.ts";
import type { Entry, Snapshot, Step } from "./plan.ts";

export const patternLabels = {
  place: "小数位值与数量级", sign: "正负号", inverse: "倒数", calculation: "数值计算",
  concept: "概念辨析", setup: "列式与建模", boundary: "范围与边界", condition: "遗漏适用条件",
};
export const strategyLabels = {
  decompose: "分步拆解", model: "先列式再计算", example: "代入具体例子", derive: "从定义推导",
  estimate: "估算数量级", diagram: "画图或制表", verify: "回代或验算", trace: "逐步追踪执行", eliminate: "排除选项",
};
export type Pattern = keyof typeof patternLabels;
export type Strategy = keyof typeof strategyLabels;
export const isPattern = (p: unknown): p is Pattern => typeof p === "string" && Object.hasOwn(patternLabels, p);
export const isStrategy = (s: unknown): s is Strategy => typeof s === "string" && Object.hasOwn(strategyLabels, s);
export type Trend = { skillId: string; pattern: Pattern; count: number; lastAt: number };
export type Habit = { strategy: Strategy; count: number; lastAt: number };
export type WeakForm = { label: string; kind: Kind; count: number; lastAt: number };
export type SkillMemory = {
  skillId: string; total: number; independentCorrect: number; hinted: number; misses: number;
  lastAt: number; dueAt: number | null; trends: Trend[]; habits: Habit[];
  forms?: WeakForm[];
};
export type Memory = { skills: SkillMemory[]; trends: Trend[]; habits: Habit[] };
export type Observation = {
  id: string; skillId: string; at: number; correct: boolean | null; hinted: boolean;
  strategy?: Strategy; pattern?: Pattern;
};

export function exactPattern(answer: string, input: string): Pattern | undefined {
  const ratio = numericComparison(answer, input);
  if (ratio === "sign") return "sign";
  if (ratio === "reciprocal") return "inverse";
  if (ratio.startsWith("too-")) return "place";
}

function habits(rows: Observation[]): Habit[] {
  const seen = new Map<Strategy, Habit>();
  for (const { strategy, at } of rows) {
    if (strategy) seen.set(strategy, { strategy, count: (seen.get(strategy)?.count ?? 0) + 1, lastAt: at });
  }
  return [...seen.values()].filter(h => h.count >= 2).sort((a, b) => b.count - a.count || b.lastAt - a.lastAt);
}

// Recompute from evidence rather than appending a permanent judgement.
// One miss is a lead. Two clean independent solutions retire a prior weakness.
function trends(rows: Observation[]): Trend[] {
  const seen = new Map<Pattern, Trend>();
  let clean = 0;
  for (const { skillId, at, pattern, hinted, correct } of rows) {
    if (correct && !hinted && !pattern) {
      if (++clean >= 2) seen.clear();
      continue;
    }
    clean = 0;
    if (pattern) seen.set(pattern, { skillId, pattern, count: (seen.get(pattern)?.count ?? 0) + 1, lastAt: at });
  }
  return [...seen.values()].filter(t => t.count >= 2).sort((a, b) => b.lastAt - a.lastAt);
}

// The authored question family is observable even without written work. It
// stays separate from an inference about why that operation went wrong.
function missedForms(rows: Entry[]) {
  const groups = new Map<string, WeakForm & { clean: number }>();
  for (const row of rows) {
    const q = question(row.skillId, row.seed, row.kind);
    if (q.prompt !== row.prompt) continue;
    const key = row.kind + ":" + q.error;
    const item = groups.get(key) ?? { label: q.error, kind: row.kind, count: 0, lastAt: 0, clean: 0 };
    if (!row.correct) {
      item.count++;
      item.lastAt = row.at;
      item.clean = 0;
    } else if (row.hinted) item.clean = 0;
    else if (++item.clean >= 2) item.count = 0;
    groups.set(key, item);
  }
  return [...groups.values()].filter(t => t.count >= 2).sort((a, b) => b.lastAt - a.lastAt)
    .map(({ label, kind, count, lastAt }) => ({ label, kind, count, lastAt }));
}

export function memoryFor(rows: readonly Entry[], state: Snapshot, external: readonly Observation[], now: number): Memory {
  const all: Observation[] = rows.filter(a => !a.checkpoint && !!a.input).map(a => ({
    id: a.id, skillId: a.skillId, at: a.at, correct: a.correct, hinted: a.hinted,
    strategy: a.diagnosis?.strategy,
    pattern: (!a.correct && skills.some(s => s.id === a.skillId && s.track === "math")
      ? exactPattern(a.answer, a.input) : undefined) ?? a.diagnosis?.pattern,
  }));
  const known = new Set(skills.map(s => s.id));
  const unique = new Map([...external, ...all].filter(r => r.at <= now && known.has(r.skillId)).map(r => [r.id, r]));
  const ordered = [...unique.values()].sort((a, b) => a.at - b.at);
  const recent = ordered.filter(a => now - a.at <= 90 * 86_400_000);
  const byId = new Map(rows.map(row => [row.id, row]));
  const summaries = skills.flatMap(({ id }) => {
    const attempts = ordered.filter(r => r.skillId === id);
    if (!attempts.length) return [];
    const window = recent.filter(a => a.skillId === id).slice(-12);
    return [{
      skillId: id, total: attempts.length, lastAt: attempts.at(-1)!.at, dueAt: state.progress[id]!.dueAt,
      independentCorrect: attempts.filter(a => a.correct && !a.hinted).length,
      misses: attempts.filter(a => a.correct === false).length, hinted: attempts.filter(a => a.hinted).length,
      trends: trends(window), habits: habits(window),
      forms: missedForms(window.flatMap(a => byId.get(a.id) ?? [])),
    }];
  }).sort((a, b) => b.lastAt - a.lastAt);
  return {
    skills: summaries, habits: habits(recent.slice(-40)),
    trends: summaries.flatMap(s => s.trends).sort((a, b) => b.count - a.count || b.lastAt - a.lastAt),
  };
}

export function practiceFor(trend: Trend): Step {
  const kind = ["concept", "boundary", "condition"].includes(trend.pattern) ? "explain"
    : trend.pattern === "setup" ? "transfer" : "standard";
  return { skillId: trend.skillId, kind };
}
