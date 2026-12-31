import type { Kind } from "./bank";
import type { Checkpoint } from "./checkpoint.ts";

export type Attempt = {
  skillId: string;
  at: number;
  prompt: string;
  kind: Kind;
  correct: boolean;
  hinted: boolean;
  elapsedMs: number;
  mode: "diagnostic" | "warmup" | "practice" | "review" | "correction";
  checkpoint?: Checkpoint;
  error?: string;
  input: string;
  seed: number;
};

type Schedule = {
  dueAt: number | null;
  /** 0 = new/relearning, 1 = short review, 2+ = next daily milestone. */
  stage: number;
  retentionDays: number[];
  delayedTransfer: boolean;
};

export type Progress = Schedule & {
  level: number | null;
  accuracy: number | null;
  independent: number;
  distinct: number;
  baselineMs: number | null;
  recentMs: number | null;
  speedMet: boolean;
  understood: boolean;
  transferred: boolean;
  fluent: boolean;
};

const MINUTE = 60_000;
const DAY = 1_440 * MINUTE;
const SHORT_REVIEW = 20 * MINUTE;
const RELEARN = 10 * MINUTE;
const MILESTONES = [1, 3, 7, 14, 30];

function nextDay(passed: number[]): number {
  const last = passed.at(-1) ?? 0;
  return MILESTONES[passed.length] ?? last + Math.min(last, 365);
}

function advance(s: Schedule, a: Attempt): void {
  if (a.hinted || !a.correct) {
    s.dueAt = a.at + RELEARN;
    s.stage = 0;
    s.retentionDays = [];
    s.delayedTransfer = false;
    return;
  }
  if (s.dueAt !== null && a.at < s.dueAt) return;
  if (s.dueAt === null || s.stage === 0) {
    s.stage = 1;
    s.dueAt = a.at + SHORT_REVIEW;
    return;
  }

  if (s.stage === 1) {
    const dayOne = s.dueAt - SHORT_REVIEW + DAY;
    s.stage = 2;
    s.dueAt = dayOne;
    if (a.at < dayOne) {
      s.dueAt = Math.max(dayOne, a.at + DAY / 2);
      return;
    }
    // A learner returning the next day can skip the short review.
  }

  // At most one delayed checkpoint per answer. Allow small delays without
  // drifting the plan, but never compress the next interval below half.
  const day = nextDay(s.retentionDays);
  s.retentionDays.push(day);
  if (day >= 7 && a.kind === "transfer") s.delayedTransfer = true;
  const gap = (nextDay(s.retentionDays) - day) * DAY;
  s.stage++;
  s.dueAt = Math.max(s.dueAt + gap, a.at + gap / 2);
}

function medianOfFive(times: number[]): number | null {
  return times.length === 5 ? times.sort((a, b) => a - b)[2]! : null;
}

/** Replay one skill's attempts in chronological order. All times are in ms. */
export function summarize(attempts: readonly Attempt[], foundation: boolean): Progress {
  const schedule: Schedule = { dueAt: null, stage: 0, retentionDays: [], delayedTransfer: false };
  const prompts = new Set<string>();
  const times = new Map<string, number>();
  let baselineMs: number | null = null;
  const results: boolean[] = [];
  let level: number | null = null;
  let understood = false;
  let transferred = false;

  for (const a of attempts) {
    // A check of one operation cannot promote or reset the entire skill.
    if (a.checkpoint) continue;
    advance(schedule, a);
    if (!a.hinted) results.push(a.correct);
    if (a.hinted || !a.correct) {
      level = !a.correct ? 0 : a.kind === "explain" ? 1 : 2;
      understood = false;
      transferred = false;
      continue;
    }

    // A quick correction after seeing the answer is practice, not proof of recall.
    if (schedule.stage === 0) continue;
    if (a.kind === "standard" && a.elapsedMs > 0 && Number.isFinite(a.elapsedMs)) {
      // Freeze the initial baseline, but let later attempts improve the recent
      // median even after the learner has exhausted a finite question bank.
      times.delete(a.prompt);
      times.set(a.prompt, a.elapsedMs);
      if (times.size === 5 && baselineMs === null) baselineMs = medianOfFive([...times.values()]);
    }
    prompts.add(a.prompt);
    if (a.kind === "explain") understood = true;
    if (a.kind === "transfer") transferred = true;
    level = Math.max(level ?? 0, a.kind === "explain" ? 1 : 3);
  }

  const recent = results.slice(-20);
  const accuracy = recent.length ? recent.filter(Boolean).length / recent.length : null;
  const recentMs = medianOfFive([...times.values()].slice(-5));
  const speedMet = times.size >= 10 && recentMs !== null && baselineMs !== null && recentMs <= baselineMs;
  const fluent = schedule.stage > 0 && understood && transferred && accuracy !== null && (foundation
    ? prompts.size >= 30 && accuracy >= 0.95 && speedMet
    : prompts.size >= 5 && accuracy >= 0.8);
  if (fluent) level = schedule.delayedTransfer ? 5 : 4;
  return {
    ...schedule, level, accuracy, distinct: prompts.size, independent: results.length,
    baselineMs, recentMs, speedMet, understood, transferred, fluent,
  };
}
