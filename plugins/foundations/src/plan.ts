import { question, skills, type Kind, type Skill } from "./bank.ts";
import { checkpointQuestion, checkpointSkills, type Checkpoint } from "./checkpoint.ts";
import type { Diagnosis } from "./diagnosis.ts";
import { memoryFor, practiceFor, type Memory, type Observation } from "./memory.ts";
import { summarize, type Attempt, type Progress } from "./schedule.ts";

export type Submission = Pick<Attempt, "skillId" | "mode" | "kind" | "input" | "hinted" | "seed" | "elapsedMs" | "checkpoint"> & { id: string; work?: string };
export type Entry = Attempt & { id: string; version: 1; answer: string; explanation: string; work?: string; diagnosis?: Diagnosis };
export type Profile = { minutes: number; term: string; luna?: boolean; everyAnswer?: boolean; sessions?: boolean };
export const defaults: Profile = { minutes: 180, term: "2027-01-19" };
const mathSkills = skills.filter(s => s.track === "math");
const foundations = mathSkills.filter(s => s.foundation).map(s => s.id);
export const diagnostic = [...foundations, "c-basics", "pointers", "linux", "python"];
export const skillById = new Map(skills.map(s => [s.id, s]));
export type Evidence = Progress & {
  count: number; last: Entry | null; lastIndex: number; assessedAt: number | null; prompts: string[];
};
export type Snapshot = {
  memory?: Memory;
  profile: Profile;
  progress: Record<string, Evidence>;
  history: Entry[];
  mistakes: Entry[];
  remaining: string[];
  activity: Pick<Entry, "skillId" | "mode" | "kind">[];
  today: { count: number; independentCorrect: number; elapsedMs: number; warmup: number };
};

export function snapshot(rows: Entry[], profile: Profile, now: number, extra: Observation[] = []): Snapshot {
  const progress: Record<string, Evidence> = {};
  const grouped = new Map(skills.map(s => [s.id, [] as Entry[]]));
  const lastIndex = new Map<string, number>();
  const tested = new Set<string>();
  const activity: Snapshot["activity"] = [];
  const today = { count: 0, independentCorrect: 0, elapsedMs: 0, warmup: 0 };
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  for (const [index, row] of rows.entries()) {
    grouped.get(row.skillId)?.push(row);
    lastIndex.set(row.skillId, index);
    if (row.mode === "diagnostic" && !row.checkpoint) tested.add(row.skillId);
    if (row.at < midnight || row.at > now) continue;
    today.count++;
    activity.push({ skillId: row.skillId, mode: row.mode, kind: row.kind });
    if (!row.hinted && row.correct) today.independentCorrect++;
    if (row.mode === "warmup") today.warmup++;
    today.elapsedMs += row.elapsedMs;
  }
  for (const skill of skills) {
    const attempts = grouped.get(skill.id)!;
    const assessments = attempts.filter(a => !a.checkpoint);
    progress[skill.id] = {
      ...summarize(assessments, skill.foundation), count: assessments.length,
      assessedAt: assessments.at(-1)?.at ?? null, lastIndex: lastIndex.get(skill.id) ?? -1,
      last: attempts.at(-1) ?? null, prompts: attempts.slice(-35).map(a => a.prompt),
    };
  }
  const state: Snapshot = {
    progress, profile, today, activity,
    remaining: diagnostic.filter(id => !tested.has(id)),
    history: rows.slice(-30).reverse(),
    mistakes: rows.filter(a => !a.correct || a.hinted).slice(-40).reverse(),
  };
  state.memory = memoryFor(rows, state, extra, now);
  return state;
}

export function orderedReviews(state: Snapshot): Skill[] {
  const due = (s: Skill) => state.progress[s.id]!.dueAt;
  return skills.filter(s => due(s) !== null).sort((a, b) => due(a)! - due(b)!);
}

export function daysLeft(profile: Profile, now: number): number {
  const d = new Date(now);
  const today = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.ceil((Date.parse(profile.term + "T00:00:00Z") - today) / 86_400_000);
}

export function missing(state: Snapshot, skill: Skill): Skill[] {
  return skill.prereqs.filter(id => (state.progress[id]!.level ?? -1) < 3).map(id => skillById.get(id)!);
}

export function plan(state: Snapshot, now: number, defer?: ReadonlySet<string>) {
  const due = orderedReviews(state).filter(s => state.progress[s.id]!.dueAt! <= now);
  const days = daysLeft(state.profile, now);
  const urgent = days > 0 && days <= 7;
  const score = (s: Skill) => {
    const p = state.progress[s.id]!;
    const level = p.level ?? 1;
    // Protect the basics first. Untested topics follow observed failures.
    const need = level < 3 || (urgent && s.foundation && level === 3) ? 0 : level === 3 && s.foundation ? 1 : level === 3 ? 2 : 3;
    return need * 1000 + (s.foundation ? 0 : 100) + level * 10 + Math.min(9, p.count);
  };
  const ready = skills.filter(s => !missing(state, s).length).sort((a, b) => score(a) - score(b));
  const available = ready.filter(s => !defer?.has(s.id));
  const math = available.filter(s => s.track === "math");
  const code = available.filter(s => s.track !== "math");
  const focus = math[0] ?? ready.find(s => s.track === "math")!;
  const weak = focus.foundation && (state.progress[focus.id]!.level ?? 0) < 3;
  const coding = code.find(s => s.track === "systems" && (state.progress[s.id]!.level ?? 0) < 3) ??
    code[0] ?? ready.find(s => s.track !== "math")!;
  // Keep 180 minutes as a ratio, move time to retrieval when the queue grows.
  const retrieval = Math.min(50, Math.max(20, due.length * 5));
  const shift = weak && state.progress[focus.id]!.level !== null ? 10 : 0;
  const weights = [20, 45 + shift - (retrieval - 20), 30, 65 - shift, retrieval];
  const minutes = weights.map(w => Math.floor(state.profile.minutes * w / 180));
  minutes[3]! += state.profile.minutes - minutes.reduce((a, b) => a + b);
  return {
    due, days, minutes, focus, coding,
    paper: weak || urgent ? focus : (math.find(s => s.id !== focus.id && state.progress[s.id]!.level === 3) ?? focus),
  };
}

export type Step = { skillId: string; kind: Kind; checkpoint?: Checkpoint; focusError?: string };
export function questionFor(step: Step, seed: number) {
  if (!step.checkpoint) return question(step.skillId, seed, step.kind);
  if (checkpointSkills[step.checkpoint] !== step.skillId) throw new Error("Checkpoint does not match its skill");
  return checkpointQuestion(step.checkpoint, seed);
}

export function reviewSteps(state: Snapshot, now: number): Step[] {
  return plan(state, now).due.map(s => {
    const p = state.progress[s.id]!;
    const trend = state.memory?.trends.find(t => t.skillId === s.id);
    const form = state.memory?.skills.find(item => item.skillId === s.id)?.forms?.[0];
    if (form && p.stage < 3) return { skillId: s.id, kind: form.kind, focusError: form.label };
    if (trend && p.stage < 3) return practiceFor(trend);
    return { skillId: s.id, kind: p.stage >= 4 ? "transfer" : p.stage === 3 && !p.understood ? "explain" : "standard" };
  });
}

export function warmup(state: Snapshot, now = Date.now()): Step[] {
  const count = 4 * Math.min(5, Math.max(1, Math.round(state.profile.minutes / 36)));
  // Use each due skill's actual checkpoint once, even when shared by courses.
  const result = reviewSteps(state, now).filter(step => skillById.get(step.skillId)?.track === "math").slice(0, count);
  const recent = new Set(state.history.filter(a => skillById.get(a.skillId)?.track === "math").slice(0, 5).map(a => a.skillId));
  const errors = new Set(state.mistakes.map(a => a.skillId));
  const candidates = mathSkills.map(({ id, foundation }) => {
    const level = state.progress[id]!.level;
    const weak = level !== null && level < 3;
    const missed = errors.has(id) && (level ?? 0) < 4;
    const weight = (foundation ? 2 : 0) + (weak ? 2 : 0) + Number(missed) + Number(recent.has(id));
    return { id, weight, used: Number(result.some(step => step.skillId === id)) };
  }).filter(s => s.weight > 0);

  // Equal weights rotate evenly on a cold start. Evidence adds practice
  // without giving an extra review checkpoint or repeating a skill in a row.
  while (result.length < count) {
    const choices = candidates.filter(s => s.id !== result.at(-1)?.skillId);
    const next = choices.sort((a, b) => (a.used + 1) / a.weight - (b.used + 1) / b.weight)[0] ?? candidates[0];
    if (!next) break;
    const level = state.progress[next.id]!.level ?? 0;
    const kind = next.used % 3 === 1 ? "explain" : next.used % 3 === 2 && level >= 3 ? "transfer" : "standard";
    result.push({ skillId: next.id, kind });
    next.used++;
  }
  return result;
}

export function practice(skillId: string, start: Kind = "standard"): Step[] {
  const kinds: Kind[] = [start, "standard", "explain", "standard", "transfer"];
  return kinds.map(kind => ({ skillId, kind }));
}

// Prefer a fresh variant. Some conceptual checks have a deliberately small pool.
export function variant(step: Step, state: Snapshot, initial: number) {
  const seen = state.progress[step.skillId]!.prompts;
  if (step.focusError && !step.checkpoint) {
    let matched;
    for (let i = 0; i < 60; i++) {
      const seed = (initial - 1 + i) % 2_147_483_647 + 1;
      const q = questionFor(step, seed);
      if (q.error !== step.focusError) continue;
      if (!seen.includes(q.prompt)) return { seed, q };
      if (!matched || q.prompt !== seen.at(-1)) matched = { seed, q };
    }
    if (matched) return matched;
  }
  for (let i = 0; ; i++) {
    const seed = (initial - 1 + i) % 2_147_483_647 + 1;
    const q = questionFor(step, seed);
    if (!seen.includes(q.prompt) || i >= 60) return { seed, q };
  }
}
