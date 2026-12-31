import { plan, reviewSteps, skillById, warmup, type Snapshot, type Step, type Submission } from "./plan.ts";
import type { NativeSignal } from "./native.ts";
import { practiceFor } from "./memory.ts";

export type CardTicket = {
  id: string; question: string; propositionName: string; isNew: boolean; dueAt: number;
};
export type CardQueue = {
  ticket: CardTicket | null; remaining: number; nextDue?: number; todayCount: number; todayMs: number;
};
export type DailyStep =
  | { type: "card"; ticket: CardTicket; label: string }
  | { type: "skill"; step: Step; mode: Submission["mode"]; label: string; lesson?: boolean };

const math = (id: string) => skillById.get(id)!.track === "math";

// Use the most recent unresolved signal once. A recognition success alone
// cannot cancel an application error, or grant any local mastery checkpoint.
function pendingSignals(state: Snapshot, signals: NativeSignal[], now: number) {
  const pending = new Map<string, NativeSignal>();
  for (const signal of signals) {
    const p = state.progress[signal.skillId];
    if (!p || signal.at > now || signal.at <= (p.assessedAt ?? 0)) continue;
    if (signal.source === "quiz" && signal.correct) continue;
    if (signal.at >= (pending.get(signal.skillId)?.at ?? 0)) pending.set(signal.skillId, signal);
  }
  return [...pending.values()].sort((a, b) => b.at - a.at);
}

// Ledger order resolves answers recorded in the same millisecond. A later
// answer to either the source or the target retires the old suggestion.
function pendingCorrections(state: Snapshot, overdue: Set<string>, now: number) {
  const pending = new Map<string, Step>();
  for (const source of Object.values(state.progress).sort((a, b) => b.lastIndex - a.lastIndex)) {
    const row = source.last, step = row?.diagnosis?.followup;
    if (!row || !step || row.mode === "correction" || row.at > now) continue;
    const target = state.progress[step.skillId];
    if (!target || target.lastIndex > source.lastIndex || pending.has(step.skillId)) continue;
    if (overdue.has(row.skillId) || overdue.has(step.skillId)) continue;
    pending.set(step.skillId, step);
  }
  return [...pending.values()];
}

// Rebuild the next action from the two authoritative histories. No persisted
// task cursor, imported copies of cards, or independent "completed" flags.
export function dailyPlan(state: Snapshot, cards: CardQueue | null, signals: NativeSignal[], now: number) {
  const reviews = reviewSteps(state, now);
  const due = reviews[0];
  const card = cards?.ticket;
  const pending = pendingSignals(state, signals, now);
  const overdue = new Set(reviews.map(r => r.skillId));
  const corrections = pendingCorrections(state, overdue, now);
  // One recheck per new pattern, including evidence from a native session.
  // A narrow numeric checkpoint or an earlier correction consumes its slot.
  for (const trend of state.memory?.trends ?? []) {
    const latest = state.progress[trend.skillId]?.last;
    if (overdue.has(trend.skillId) || (latest && latest.at >= trend.lastAt) ||
      pending.some(s => s.skillId === trend.skillId) || corrections.some(s => s.skillId === trend.skillId)) continue;
    corrections.push(practiceFor(trend));
  }
  const repair = pending.filter(s => (!s.correct || s.hinted) && !overdue.has(s.skillId));
  const independent = new Set(pending.filter(s => s.correct && !s.hinted).map(s => s.skillId));
  const base = plan(state, now, independent);
  // A recent independent Practice solution calls for a delayed transfer check.
  // Do not immediately repeat the corresponding cold-start question.
  const diagnostics = state.remaining.filter(id => !state.progress[id]!.count && !pending.some(s => s.skillId === id));
  const transfers = pending.filter(s => independent.has(s.skillId) && !overdue.has(s.skillId) && now - s.at >= 86_400_000);
  const elapsed = state.today.elapsedMs + (cards?.todayMs ?? 0);
  const timeUp = elapsed >= state.profile.minutes * 60_000;
  const completed = state.today.count + (cards?.todayCount ?? 0);

  const drills = state.activity.filter(a => a.mode === "practice");
  const warm = warmup(state, now).filter(s => !independent.has(s.skillId));
  const warmed = state.activity.filter(a => a.mode !== "practice" && a.mode !== "correction" && math(a.skillId));
  const mathDrills = drills.filter(a => math(a.skillId));
  const codeDrills = drills.filter(a => !math(a.skillId));
  const warmLeft = Math.max(0, warm.length - warmed.length);
  const mathLeft = independent.has(base.focus.id) ? 0 : Math.max(0, Math.max(1, Math.round((base.minutes[1]! + base.minutes[2]!) / 10)) - mathDrills.length);
  const codeLeft = independent.has(base.coding.id) ? 0 : Math.max(0, Math.max(1, Math.round(base.minutes[3]! / 10)) - codeDrills.length);

  function practiceStep(isMath: boolean): DailyStep {
    const done = isMath ? mathDrills : codeDrills;
    const onPaper = isMath && done.length > 0 && done.length % 3 === 2;
    const candidate = isMath ? onPaper ? base.paper : base.focus : base.coding;
    const last = done.at(-1);
    // Keep a short sequence together while a learner needs help. Re-rank
    // after three attempts even when the skill has not yet been mastered.
    const skillId = last && done.length % 3 && !independent.has(last.skillId) && (state.progress[last.skillId]!.level ?? 0) < 3
      ? last.skillId : candidate.id;
    const p = state.progress[skillId]!;
    const lesson = !done.some(d => d.skillId === skillId) && (p.level ?? 0) < 3;
    const kind = (p.level ?? 0) < 3 ? (p.last?.kind === "standard" ? "explain" : "standard")
      : !p.understood ? "explain" : "transfer";
    return { type: "skill", mode: "practice", step: { skillId, kind }, lesson,
      label: isMath ? onPaper ? "纸笔推导" : "数学应用" : "编程练习" };
  }

  function choose(): DailyStep | null {
    if (timeUp) return null;
    // Use actual deadlines for retrieval. New cards never jump an overdue skill.
    if (card && !card.isNew && (!due || card.dueAt <= state.progress[due.skillId]!.dueAt!)) {
      return { type: "card", ticket: card, label: "卡片复习" };
    }
    if (due) return { type: "skill", mode: "review", step: due, label: "到期复测" };
    if (corrections.length) return { type: "skill", mode: "correction", step: corrections[0]!, label: "针对性巩固" };
    const transfer = transfers[0];
    const gap = repair[0] ?? transfer;
    const trend = state.memory?.trends.find(t => t.skillId === gap?.skillId);
    if (gap) return { type: "skill", mode: "review",
      step: gap !== transfer && trend ? practiceFor(trend) : { skillId: gap.skillId, kind: gap === transfer ? "transfer" : "standard" },
      label: gap === transfer ? "Practice · 迁移复测" : gap.source === "quiz" ? "教学错题复测" : "Practice · 薄弱项复测" };
    // Interleave introductions so a large new deck cannot crowd out training.
    if (card && (cards?.todayCount ?? 0) <= Math.floor(state.today.count / 3)) {
      return { type: "card", ticket: card, label: "新卡学习" };
    }
    if (diagnostics.length) return { type: "skill", mode: "diagnostic", label: "起点诊断",
      step: { skillId: diagnostics[0]!, kind: "standard" } };
    if (warmLeft) {
      // Consume one matching slot for each completed skill despite changing
      // weights. Prefer a different skill to the one just answered.
      const pool = [...warm];
      for (const a of warmed) {
        const i = pool.findIndex(t => t.skillId === a.skillId);
        if (i >= 0) pool.splice(i, 1);
      }
      const step = pool.find(t => t.skillId !== state.history[0]?.skillId) ?? pool[0]!;
      return { type: "skill", mode: "warmup", step, label: "数学热身" };
    }
    if (mathLeft && (!codeLeft || mathDrills.length <= codeDrills.length)) return practiceStep(true);
    if (codeLeft) return practiceStep(false);
    if (card) return { type: "card", ticket: card, label: "新卡学习" };
    return null;
  }
  const next = choose();
  return { ...base, next, timeUp, completed, elapsed, warmLeft, mathLeft, codeLeft,
    diagnostics: diagnostics.length, corrections: corrections.length,
    repairs: repair.length + transfers.length, cardCount: cards?.remaining ?? 0 };
}
