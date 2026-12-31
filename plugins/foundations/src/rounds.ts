import type { PluginBackendContext } from "learnharness-plugin-api";
import { fields, identify, kinds, openingSkill, practiceGrade, quizGrade, results, type Session } from "./native.ts";

export type NativeAnswer = {
  id: string; sessionId: string; messageId: string; at: number; skillId: string;
  source: "quiz" | "practice" | "teach" | "tutor";
  prompt: string; work: string; correct: boolean | null; hinted: boolean;
  /** Present for multiple-choice responses. Empty means no authored reasoning. */
  reasoning?: string;
};

type Message = Session["messages"][number];
type Context = PluginBackendContext;
const text = (s: unknown) => typeof s === "string" ? s.trim() : "";
const privateText = /https?:\/\/|file:|data:.*;base64|[a-z]:[\\/]|[\w.+-]+@[\w.-]+\.\w+|(?:token|password|api[_ -]?key|密码|密钥)\s*[:=：]|(?:sk-|Bearer\s+)[\w-]{8,}/i;
const questions = new Set(["quiz", "probe", "explain", "recall"]);
const usable = (m: Message) => m.role === "assistant" && !["aborted", "pending", "error", "length"].includes(m.stopReason);

function plainResponse(m: Extract<Message, { role: "user" }>) {
  const work = typeof m.content === "string" ? m.content.trim()
    : m.content.every(b => b.type === "text") ? m.content.map(b => b.text).join(" ").trim() : "";
  if (/^【基础训练|^(?:请|帮我|给我|换|重新|再来|继续|谢谢|你好|好的|下一题|please\b|thanks?\b)/i.test(work)) return "";
  // Ordinary conversation is not a quiz. Require evidence of an attempted answer.
  return /[\d=+*/^]|我(?:先|算|用|认为|觉得|猜|选|把)|因为|所以|应该|分[子母]|相乘|取倒数|答案|^[-a-z]$|\b(?:because|divide|multiply|answer|think)\b/i.test(work)
    || identify(work) ? work : "";
}

// The caller establishes a pre-write boundary. Never scan old answers as
// candidates or use titles, hidden solutions, tool outputs or side threads as work.
function collect(session: Session, start: number) {
  const { messages } = session;
  const fresh = new Set(messages.slice(start).map(m => m.id));
  const rows: NativeAnswer[] = [];
  const emit = (m: Message, skillId: string | undefined, prompt: string, work: string,
    source: NativeAnswer["source"], correct: boolean | null, hinted: boolean, reasoning?: string) => {
    if (!skillId || !prompt || !work || prompt.length > 800 || work.length > 1200 ||
      privateText.test(prompt) || privateText.test(work) || !Number.isSafeInteger(m.timestamp) || m.timestamp < 1) return;
    rows.push({ id: "native:" + session.id + ":" + m.id, sessionId: session.id, messageId: m.id,
      at: m.timestamp, skillId, prompt, work, source, correct, hinted,
      ...(reasoning === undefined ? {} : { reasoning }) });
  };
  let opening = openingSkill(session);
  let started = false;
  let prose = "";
  let active: { id: string; prompt: string; skillId?: string; count: number; last?: NativeAnswer } | undefined;
  let awaiting = false;
  for (const [i, m] of messages.entries()) {
    if (m.role === "user") {
      if (started && i >= start && prose && !active) {
        const work = plainResponse(m);
        const source = session.kind === "foundations:tutor" ? "tutor" : session.kind === "practice" ? "practice" : "teach";
        emit(m, identify(prose, opening), prose, work, source, null, false);
      }
      if (prose) opening = undefined;
      started = true;
      prose = "";
      continue;
    }
    if (m.role === "custom" && active) {
      const data = fields(m.details);
      if (data.problemCallId !== active.id) continue;
      if (m.customType === "problem-dismissed") active = undefined;
      else if (m.customType === "practice-thinking") {
        active.count++;
        active.last = undefined;
        if (i >= start && !data.images) {
          emit(m, active.skillId, active.prompt, text(data.text), "practice", null, active.count > 1);
          if (rows.at(-1)?.messageId === m.id) active.last = rows.at(-1);
        }
      }
      continue;
    }
    if (m.role !== "assistant") continue;
    prose = "";
    awaiting = false;
    if (!usable(m)) continue;
    const batch = results(messages, i + 1);
    const calls = m.content.filter(b => b.type === "toolCall");
    if (new Set(calls.map(c => c.id)).size !== calls.length) continue;
    if (calls.every(c => c.name === "send_to_user")) {
      // Restrict free replies to the immediate, visible question paragraph.
      const parts = m.content.map(b => b.type === "text" ? b.text : b.type === "toolCall" &&
        batch.get(b.id)?.isError === false && !b.argumentsError ? text(fields(b.arguments).message) : "");
      const last = parts.join("\n").trim().split(/\n\s*\n/).at(-1)?.trim() ?? "";
      if (/[?？]$/.test(last) && last.length <= 400) prose = last;
    }
    for (const call of calls) {
      const r = batch.get(call.id);
      if (!r && questions.has(call.name)) awaiting = true;
      if (!r || r.isError !== false || r.toolName !== call.name || call.argumentsError ||
        r.lhQuestionOccurrence || r.lhPracticePose || r.lhPracticeClose) continue;
      const args = fields(call.arguments);
      if (session.kind === "practice") {
        if (call.name === "problem") {
          const prompt = text(args.statement);
          active = { id: call.id, prompt, skillId: identify(prompt, opening), count: 0 };
          opening = undefined;
        } else if (call.name === "conclude" && active) {
          const grade = practiceGrade(args, active.count);
          if (active.last && grade) Object.assign(active.last, grade);
          active = undefined;
        }
      } else if (questions.has(call.name)) {
        if (!fresh.has(r.id)) { opening = undefined; continue; }
        const data = fields(r.details), prompt = text(data.questionText);
        const title = session.tree?.nodes.find(n => n.id === args.nodeId)?.title ?? "";
        const skill = identify(prompt + "\n" + title, opening);
        opening = undefined;
        if (data.images || data.dismissed || data.dontKnow ||
          (args.question && text(args.question) !== prompt)) continue;
        const choice = call.name === "quiz" || call.name === "probe";
        // A pre-lesson prediction can reveal a strategy, not mastery.
        const prediction = call.name === "quiz" && data.kind === "quiz" &&
          data.questionType === "predict" && args.type === "predict";
        const grade = choice && !prediction ? quizGrade(args, data) : null;
        if (grade === undefined || (!choice && data.kind !== "explain")) continue;
        const answer = choice && Array.isArray(data.answers)
          ? data.answers.map(a => text(fields(a).label)).filter(Boolean).join("、") : text(data.text);
        const reasoning = text(data.thinking ?? data.note);
        const work = [answer, reasoning].filter(Boolean).join("\n");
        emit(r, skill, prompt, work, "quiz", grade, choice, choice ? reasoning : undefined);
      }
    }
  }
  return { rows, awaiting };
}

// A session deletion, transcript removal or unreadable source immediately
// withdraws derived evidence from callers. No stored transcript copies needed.
export function liveRounds<T extends { sessionId: string; messageId: string }>(learning: Context["learning"], rows: T[]): T[] {
  const ids = new Map<string, Set<string>>();
  return rows.filter(row => {
    if (!ids.has(row.sessionId)) {
      const set = new Set<string>();
      ids.set(row.sessionId, set);
      try {
        const session = learning.getSession(row.sessionId);
        if (session?.id === row.sessionId && kinds.has(session.kind ?? "teach")) {
          for (const m of session.messages) set.add(m.id);
        }
      } catch { /* An unsupported or deleted session cannot supply evidence. */ }
    }
    return ids.get(row.sessionId)!.has(row.messageId);
  });
}

export function observeRounds(ctx: Context, enabled: () => boolean | Promise<boolean>,
  consume: (row: NativeAnswer) => Promise<void>): void {
  if (!ctx.events?.on) return;
  type Boundary = { ids: string[]; allowed: Promise<boolean>; waiting: boolean };
  const pending = new Map<string, Boundary>();
  const allowed = async () => { try { return !!await enabled(); } catch { return false; } };
  ctx.events.on(async event => {
    if (ctx.signal.aborted || !["turn-started", "turn-settled", "record-changed"].includes(event.type) ||
      !("chatId" in event) || !event.chatId) return;
    const id = event.chatId;
    const before = pending.get(id);
    if (event.type !== "turn-started" && (!before || before.waiting !== (event.type === "record-changed"))) return;
    pending.delete(id);
    try {
      // Both reads are synchronous: a following save must not race the boundary.
      const chat = ctx.learning.getSession(id);
      if (!chat || chat.id !== id || !kinds.has(chat.kind ?? "teach")) return;
      const ids = chat.messages.map(m => m.id);
      if (ids.some(key => !key) || new Set(ids).size !== ids.length) return;
      if (event.type === "turn-started") {
        pending.set(id, { ids, allowed: allowed(), waiting: false });
        return;
      }
      if (!before || before.ids.some((prior, i) => ids[i] !== prior)) return;
      if (event.type === "record-changed") {
        const extra = chat.messages[before.ids.length];
        if (ids.length !== before.ids.length + 1 || extra?.role !== "toolResult" || !questions.has(extra.toolName)) {
          if (ids.length === before.ids.length) pending.set(id, before);
          return;
        }
      }
      const { rows, awaiting } = collect(chat, before.ids.length);
      // Parallel quizzes can persist an answer and emit record-changed
      // without a new turn. Accept only a batch we observed being posed.
      if (awaiting) pending.set(id, { ids, allowed: allowed(), waiting: true });
      if (!rows.length || !await before.allowed) return;
      for (const row of rows) {
        if (!await allowed() || ctx.signal.aborted || !liveRounds(ctx.learning, [row]).length) continue;
        await consume(row);
      }
    } catch { /* Optional analysis must never interrupt the native session. */ }
  });
}
