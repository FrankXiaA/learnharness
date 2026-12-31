import type { PluginBackendContext } from "learnharness-plugin-api";
import { skills } from "./bank.ts";

type Learning = Pick<PluginBackendContext["learning"], "listSessions" | "getSession">;
export type Session = NonNullable<ReturnType<Learning["getSession"]>>;
type Message = Session["messages"][number];
type Result = Extract<Message, { role: "toolResult" }>;
type Fields = Record<string, unknown>;

/** Transient evidence for planning. Never copy learner text, inferred duration,
 * solutions or grades into the Foundations answer ledger. */
export type NativeSignal = {
  id: string;
  skillId: string;
  at: number;
  source: "quiz" | "practice";
  correct: boolean;
  /** True for all recognition questions and any assisted or repaired solution. */
  hinted: boolean;
};

const sessionLimit = 32;
const lookback = 90 * 86_400_000;
export const kinds = new Set(["teach", "practice", "foundations:tutor"]);

// Narrow subject terms only. Never match a session title, course number,
// answer, verdict, solution or a word like "log" in a debugging question.
const terms: Record<string, RegExp> = {
  arithmetic: /通分|约分|分数(?:运算|加减|乘除)|百分数|\b(?:fractions?|percentages?)\b/i,
  algebra: /解方程|一元一次方程|合并同类项|代数化简|\blinear equation\b/i,
  powers: /指数运算|负指数|平方根|根式|\b(?:exponents?|square root)\b/i,
  logs: /对数换底|对数运算|换底公式|\blogarithms?\b(?!\s*of likelihood)/i,
  ln: /自然对数|\bnatural log(?:arithm)?\b/i,
  functions: /复合函数|反函数|函数的定义域|\b(?:inverse|composite) functions?\b/i,
  notation: /求和符号|连乘符号|\bsummation notation\b/i,
  logic: /交集|并集|逻辑蕴含|全称量词|\b(?:set intersection|universal quantifier)\b/i,
  calculus: /求导|链式法则|(?<!偏)导数|\bchain rule\b/i,
  integrals: /定积分|积分限|不定积分|\b(?:definite |indefinite )?integrals?\b/i,
  vectors: /向量内积|点积|\b(?:dot product|inner product)\b/i,
  matrices: /矩阵(?:乘法|相乘|转置)|转置矩阵|\bmatrix (?:multiplication|product|transpose)\b/i,
  gradients: /偏导|梯度(?!下降)|\bpartial derivatives?\b/i,
  probability: /条件概率|事件独立性|\bconditional probability\b/i,
  statistics: /数学期望|方差|概率密度|\b(?:variance|expected value|probability density)\b/i,
  estimation: /似然|参数估计|\b(?:maximum likelihood|parameter estimation)\b/i,
  optimization: /梯度下降|平方损失|\b(?:gradient descent|squared loss)\b/i,
  "c-basics": /C\s*语言.{0,8}(?:变量|循环|整除)|\binteger division in C\b/i,
  pointers: /指针|解引用|\b(?:pointers?|dereference)\b/i,
  arrays: /C\s*(?:语言)?\s*(?:数组|字符串)|\b(?:strlen|C array)\b/i,
  memory: /动态内存|释放内存|\b(?:malloc|calloc|realloc|double free)\b/i,
  linux: /Linux\s*(?:命令|编译)|\b(?:gcc|clang)\b/i,
  debugging: /\bgdb\b/i,
  python: /Python.{0,15}(?:列表|切片|循环|序列|range|list|slice|loop)/i,
  numpy: /\bnumpy\b|\bnp\.(?:array|dot|matmul)\b/i,
};

export function openingSkill(session: Session) {
  const first = session.messages.find(m => m.role === "user");
  const text = typeof first?.content === "string" ? first.content : first?.content.find(b => b.type === "text")?.text;
  const id = text?.trim().match(/^【基础训练 · ([a-z-]+)】/)?.[1];
  return skills.find(s => s.id === id)?.id;
}

export function identify(prompt: string, opening?: string) {
  const matches = skills.filter(s => prompt.includes(s.title) || terms[s.id]?.test(prompt));
  if (matches.length > 1 || (matches.length && opening && matches[0]!.id !== opening)) return;
  return matches[0]?.id ?? opening;
}

export function fields(value: unknown): Fields {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Fields : {};
}

export function quizGrade(args: Fields, answer: Fields) {
  if (answer.kind !== "quiz" || answer.dismissed || typeof answer.correct !== "boolean" ||
      (args.type !== undefined && args.type !== "check") ||
      (answer.questionType !== undefined && answer.questionType !== "check")) return;
  if (answer.dontKnow === true) return answer.correct ? undefined : false;
  if (!Array.isArray(answer.answers) || !answer.answers.length) return;
  const indices = answer.answers.map(item => fields(item).index);
  if (indices.some(i => typeof i !== "number" || !Number.isSafeInteger(i) || i < 1)) return;
  const key = answer.correctIndices;
  if (Array.isArray(key) && (!key.length || answer.correct !== (key.length === indices.length && key.every(i => indices.includes(i))))) return;
  return answer.correct;
}

export function practiceGrade(args: Fields, submissions: number) {
  if (!submissions || !["solved", "solvedWithHints", "surrendered"].includes(String(args.outcome))) return;
  return {
    correct: args.outcome !== "surrendered",
    hinted: submissions !== 1 || args.outcome !== "solved" || args.rung !== null || args.missClass !== null || args.retest !== false,
  };
}

// Resolve call IDs within one assistant batch. IDs may recur later, and the
// acknowledgements of a conclude → problem pair may arrive in reverse order.
export function results(messages: Message[], start: number) {
  const batch = new Map<string, Result | null>();
  for (let i = start; i < messages.length; i++) {
    const m = messages[i]!;
    if (m.role === "assistant" || m.role === "user") break;
    if (m.role === "toolResult") batch.set(m.toolCallId, batch.has(m.toolCallId) ? null : m);
  }
  return batch;
}

function project(session: Session): NativeSignal[] {
  const signals: NativeSignal[] = [];
  const { messages } = session;
  let opening = openingSkill(session);
  let active: { callId: string; skillId: string; submissions: number } | undefined;
  for (const [index, message] of messages.entries()) {
    if (message.role === "custom" && active) {
      const details = fields(message.details);
      if (details.problemCallId !== active.callId) continue;
      if (message.customType === "problem-dismissed") active = undefined;
      else if (message.customType === "practice-thinking" &&
          ((typeof details.text === "string" && details.text.trim()) ||
           (Array.isArray(details.images) && details.images.length))) active.submissions++;
      continue;
    }
    if (message.role !== "assistant" || ["aborted", "error", "pending"].includes(message.stopReason)) continue;
    const batch = results(messages, index + 1);
    const calls = message.content.filter(part => part.type === "toolCall");
    if (new Set(calls.map(c => c.id)).size !== calls.length) continue;
    for (const call of calls) {
      const result = batch.get(call.id);
      if (!result || result.isError !== false || result.toolName !== call.name || call.argumentsError ||
          result.lhQuestionOccurrence || result.lhPracticePose || result.lhPracticeClose || !result.id) continue;
      const args = fields(call.arguments);
      const key = { id: `native:${session.id}:${result.id}`, at: result.timestamp };
      if (session.kind === "practice") {
        if (call.name === "problem") {
          const skillId = typeof args.statement === "string" && args.statement.trim() && identify(args.statement, opening);
          opening = undefined;
          active = skillId ? { callId: call.id, skillId, submissions: 0 } : undefined;
        } else if (call.name === "conclude" && active) {
          const grade = practiceGrade(args, active.submissions);
          if (grade) signals.push({ ...key, source: "practice", skillId: active.skillId, ...grade });
          active = undefined;
        }
      } else if (call.name === "quiz" || call.name === "probe") {
        const answer = fields(result.details);
        const correct = quizGrade(args, answer);
        if (correct === undefined || typeof answer.questionText !== "string" || !answer.questionText.trim()) continue;
        const node = session.tree?.nodes.find(n => n.id === args.nodeId);
        const skillId = identify(answer.questionText + "\n" + (node?.title ?? ""), opening);
        opening = undefined;
        if (skillId) signals.push({ ...key, source: "quiz", skillId, correct, hinted: true });
      }
    }
  }
  return signals;
}

/** A bounded, read-only projection of settled sessions. Removing a native
 * session removes its signals on the next read. An unreadable chat must
 * never prevent local exercises from working. */
export function nativeSignals(learning: Learning, now: number): NativeSignal[] {
  const since = now - lookback;
  let sessions: ReturnType<Learning["listSessions"]>;
  try { sessions = learning.listSessions(); } catch { return []; }
  const recent = sessions.filter(s => kinds.has(s.kind) && !s.busy && !s.compacting && Date.parse(s.updatedAt) >= since)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.id.localeCompare(b.id));
  const found = new Map<string, NativeSignal>();
  const ids = new Set(recent.map(s => s.id));
  for (const id of [...ids].slice(0, sessionLimit)) {
    try {
      const session = learning.getSession(id);
      if (!session || session.id !== id || !kinds.has(session.kind ?? "teach")) continue;
      for (const signal of project(session)) {
        if (Number.isSafeInteger(signal.at) && signal.at >= since && signal.at <= now) found.set(signal.id, signal);
      }
    } catch { /* A concurrent deletion or an unsupported record affects only this session. */ }
  }
  return [...found.values()].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}
