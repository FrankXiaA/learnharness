import { question, skills, type Kind, type Skill } from "./bank.ts";
import { summarize, type Attempt, type Progress } from "./schedule.ts";

export type Submission = Pick<Attempt, "skillId" | "mode" | "kind" | "input" | "hinted" | "seed" | "elapsedMs"> & { id: string };
export type Entry = Attempt & { id: string; version: 1; answer: string; explanation: string };
export type Profile = { minutes: number; term: string };
export const defaults: Profile = { minutes: 180, term: "2027-01-19" };
export const diagnostic = ["arithmetic", "algebra", "powers", "logs", "ln", "functions", "notation", "c-basics", "pointers", "linux", "python"];
export const skillById = new Map(skills.map(s => [s.id, s]));
export type Evidence = Progress & { count: number; last: Entry | null; prompts: string[] };
export type Snapshot = {
  profile: Profile;
  progress: Record<string, Evidence>;
  history: Entry[];
  mistakes: Entry[];
  remaining: string[];
  today: { count: number; independentCorrect: number; elapsedMs: number; warmup: number };
};

export function snapshot(rows: Entry[], profile: Profile, now: number): Snapshot {
  const progress: Record<string, Evidence> = {};
  const grouped = new Map(skills.map(s => [s.id, [] as Entry[]]));
  const tested = new Set<string>();
  const today = { count: 0, independentCorrect: 0, elapsedMs: 0, warmup: 0 };
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  for (const row of rows) {
    grouped.get(row.skillId)?.push(row);
    if (row.mode === "diagnostic") tested.add(row.skillId);
    if (row.at < midnight || row.at > now) continue;
    today.count++;
    if (!row.hinted && row.correct) today.independentCorrect++;
    if (row.mode === "warmup") today.warmup++;
    today.elapsedMs += row.elapsedMs;
  }
  for (const skill of skills) {
    const attempts = grouped.get(skill.id)!;
    progress[skill.id] = {
      ...summarize(attempts, skill.foundation), count: attempts.length,
      last: attempts.at(-1) ?? null, prompts: attempts.slice(-35).map(a => a.prompt),
    };
  }
  return {
    progress, profile, today,
    remaining: diagnostic.filter(id => !tested.has(id)),
    history: rows.slice(-30).reverse(),
    mistakes: rows.filter(a => !a.correct || a.hinted).slice(-40).reverse(),
  };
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

export function plan(state: Snapshot, now: number) {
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
  const math = ready.filter(s => s.track === "math");
  const code = ready.filter(s => s.track !== "math");
  const focus = math[0]!;
  const weak = focus.foundation && (state.progress[focus.id]!.level ?? 0) < 3;
  const coding = code.find(s => s.track === "systems" && (state.progress[s.id]!.level ?? 0) < 3) ?? code[0]!;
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

export type Step = { skillId: string; kind: Kind };
export function reviewSteps(state: Snapshot, now: number): Step[] {
  return plan(state, now).due.map(s => {
    const p = state.progress[s.id]!;
    return { skillId: s.id, kind: p.stage >= 4 ? "transfer" : p.stage === 3 && !p.understood ? "explain" : "standard" };
  });
}

export function warmup(state: Snapshot): Step[] {
  const recent = [...new Set(state.history.map(a => a.skillId).filter(id => skillById.get(id)?.track === "math"))];
  const errors = [...new Set(state.mistakes.map(a => a.skillId).filter(id => skillById.get(id)?.track === "math"))];
  const groups = [["powers", "logs", "ln"], ["algebra", "arithmetic"], recent.length ? recent : ["functions", "notation"], errors.length ? errors : ["logs", "algebra", "powers", "ln"]];
  const count = Math.min(5, Math.max(1, Math.round(state.profile.minutes / 36)));
  const result: Step[] = [];
  for (let i = 0; i < count; i++) {
    groups.forEach((group, j) => {
      const id = group[i % group.length]!;
      const p = state.progress[id]!;
      const kind = j === 3 && (p.level ?? 0) >= 3 ? "transfer" : i > 0 && i % 3 === 0 ? "explain" : "standard";
      result.push({ skillId: id, kind });
    });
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
  for (let i = 0; ; i++) {
    const seed = (initial - 1 + i) % 2_147_483_647 + 1;
    const q = question(step.skillId, seed, step.kind);
    if (!seen.includes(q.prompt) || i >= 60) return { seed, q };
  }
}
