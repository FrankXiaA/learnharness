import type { PluginFrontendContext } from "learnharness-plugin-api";
import { numericComparison, similar, skills, type Kind, type Skill } from "./bank.ts";
import { advisorFor, advisorName, advisors, comparison, type Diagnosis } from "./diagnosis.ts";
import { patternLabels, strategyLabels } from "./memory.ts";
import { registerStudyGraph } from "./graph-ui.ts";
import { renderLab } from "./lab.ts";
import { dailyPlan, type CardQueue, type CardTicket, type DailyStep } from "./daily.ts";
import type { NativeSignal } from "./native.ts";
import { openStudySession } from "./handoff.ts";
import { adviceMath, exerciseMath } from "./exercise-math.ts";
import { factMath } from "./facts.ts";
import {
  missing, orderedReviews, plan, practice, questionFor, reviewSteps, skillById, variant,
  type Entry, type Evidence, type Snapshot, type Step, type Submission,
} from "./plan.ts";

const modeName = { diagnostic: "起点诊断", warmup: "数学热身", review: "到期复习", practice: "专项练习", correction: "针对性巩固" };
const degrees = { sound: "已写的步骤成立", partial: "部分步骤成立", rethink: "有一步需要调整", unclear: "还需核实" };
const focusName = { place: "小数位值与数量级", sign: "正负号", inverse: "倒数" };
const topic = (step: Step) => step.checkpoint ? focusName[step.checkpoint] : skillById.get(step.skillId)!.title;
const another = (a: Entry): Task => a.checkpoint ? { skillId: a.skillId, kind: a.kind, checkpoint: a.checkpoint }
  : { skillId: a.skillId, seed: similar(a.skillId, a.seed, a.kind), kind: a.kind };
const kindName = { standard: "独立作答", explain: "概念辨析", transfer: "情境应用" };
const levels = ["待巩固", "理解", "辅助完成", "独立应用", "熟练应用", "长期掌握"];
const pages = ["今日计划", "学习路线", "复习与错题", "实验室"] as const;
type Page = typeof pages[number];
type Task = Step & { seed?: number };
type Action = () => void;
const level = (p: Evidence) => p.level === null ? "未测试" : "L" + p.level + " · " + levels[p.level];
const stamp = (at: number) => new Date(at).toLocaleString("zh-CN", {
  month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
});
function dueLabel(at: number | null) {
  if (at === null) return "首次作答后安排";
  const gap = Math.ceil((at - Date.now()) / 60_000);
  return at <= Date.now() ? "已到期" : gap <= 60 ? gap + " 分钟后" : stamp(at);
}
function percent(n: number | null) { return n === null ? "—" : Math.round(n * 100) + "%"; }
function seconds(n: number | null) { return n === null ? "—" : (n / 1000).toFixed(1) + " 秒"; }

export function activate(ctx: PluginFrontendContext) {
  // Consume the sidebar intent only after a live mount has finished loading.
  // Plain links and reloads can still show the dashboard without starting work.
  const launch: { requested: boolean; begin?: Action } = { requested: false };
  const openGraph = registerStudyGraph(ctx);
  ctx.registerView({ id: "today", name: "今日学习", mount: (container, signal) => mount(ctx, container, signal, launch, openGraph) });
  ctx.registerAction({ id: "open", name: "开始今日学习", run: () => {
    if (launch.begin) launch.begin();
    else { launch.requested = true; ctx.app.openView("today"); }
  } });
  ctx.placeAction({ id: "sidebar", actionId: "open", location: "sidebar" });
}

function mount(ctx: PluginFrontendContext, container: HTMLElement, signal: AbortSignal,
  launch: { requested: boolean; begin?: Action }, openGraph: Action) {
  const doc = container.ownerDocument;
  const win = doc.defaultView!;
  function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  }
  const line = (text: string) => el("p", "fd-muted", text);
  // The host owns KaTeX, its fonts, Markdown sanitation and accessibility.
  // Each successive question retires all of the previous view's widgets.
  let content = new AbortController();
  function formatted(cls: string, text: string, heading = false) {
    const node = el("div", cls);
    if (heading) {
      node.setAttribute("role", "heading");
      node.setAttribute("aria-level", "1");
    }
    if (!text.includes("$") && !/\\[([]/.test(text)) {
      node.textContent = text;
      return node;
    }
    node.classList.add("fd-markdown");
    ctx.ui.mountMarkdown(node, { text }, { signal: content.signal });
    return node;
  }
  function lesson(s: Skill) {
    return [formatted("fd-prose", s.lesson), formatted("fd-example", s.example)];
  }
  function response(s: Skill, a: Entry, correct: boolean) {
    const value = correct ? a.answer : a.input;
    // Arbitrary typed answers stay text. Only our own options or numeric
    // fractions can enter the math renderer.
    const known = correct || /^[-+−]?\d+\s*\/\s*\d+$/.test(value) ||
      questionFor(a, a.seed).choices?.includes(value);
    const label = el("span", "", correct ? "正确答案" : "你的答案");
    const row = group(label, known ? formatted("", exerciseMath(s, value)) : el("span", "", value || "暂时不会"));
    row.classList.add(correct ? "fd-key" : "fd-muted");
    return row;
  }
  const title = (text: string) => el("h2", "", text);
  const tag = (text: string) => el("span", "fd-tag", text);
  function button(label: string, click: Action, variant = "") {
    const node = el("button", "fd-btn " + variant, label);
    node.type = "button";
    node.onclick = click;
    return node;
  }
  function group(...items: HTMLElement[]) {
    const node = el("div", "fd-row");
    node.append(...items);
    return node;
  }
  function metric(value: string, label: string) {
    const box = el("div", "fd-metric");
    box.append(el("strong", "", value), line(label));
    return box;
  }
  const root = el("div", "lh-foundations");
  root.lang = "zh-CN";
  const main = el("div", "fd-main");
  const nav = el("nav", "fd-nav");
  nav.setAttribute("aria-label", "基础训练");
  root.append(nav, main);
  container.append(root);
  // The native control keeps the shared subscription catalog in sync while
  // this view is mounted. Selecting a different provider is deliberately disabled.
  let modelShown = false;
  function showModel() {
    if (modelShown) return;
    modelShown = true;
    const slot = el("div");
    const footer = group(line("ChatGPT 订阅 · 数值与选择题"), slot, line("书面思路 · " + advisorName(advisorFor("步骤"))));
    footer.classList.add("fd-provider");
    root.append(footer);
    ctx.ui.mountModelPicker(slot, { value: { provider: "chatgpt", id: advisors.luna }, disabled: true, onChange() {} }, { signal });
  }
  function diagnosisBox(info: Diagnosis, skill: Skill, showNext = false) {
    const box = el("div", "fd-analysis");
    const sentence = (text: string) => {
      const math = adviceMath(skill, text);
      return text === math ? el("p", "", text) : formatted("", math);
    };
    const heading = info.source === "local" ? "数值核对" : advisorName(info.source) + " · " +
      (info.degree === "unclear" ? "作答反馈" : degrees[info.degree]);
    box.append(el("strong", "", heading), sentence(info.reason), sentence(info.tip));
    if (info.strategy) box.append(line("本次思路 · " + strategyLabels[info.strategy]));
    if (showNext && info.followup) {
      box.append(line("针对性巩固 · " + topic(info.followup) + (info.followup.kind === "explain" ? " · 概念辨析" : "")));
    }
    return box;
  }
  function evaluation(a: Entry) {
    const box = el("div", "fd-evaluation");
    if (a.work) box.append(line("你的思路 · " + a.work));
    if (a.diagnosis) {
      const skill = skillById.get(a.skillId)!;
      if (a.diagnosis.source !== "local" && !a.correct && skill.track === "math") {
        const fact = comparison(questionFor(a, a.seed), a.input);
        if (fact) box.append(line(fact.reason));
      }
      box.append(diagnosisBox(a.diagnosis, skill, a.mode !== "correction"));
    }
    return box;
  }
  let state: Snapshot;
  let cards: CardQueue | null = null;
  let signals: NativeSignal[] = [];
  let libraryFailed = false;
  let day = new Date().toDateString();
  let dailyActive = false;
  const agenda = () => dailyPlan(state, cards, signals, Date.now());
  let current: Page = "今日计划";
  let busy = false;
  let refresh: Action | undefined;
  let course = "全部";
  function clear(poll?: Action) {
    content.abort();
    content = new AbortController();
    refresh = poll;
    main.replaceChildren();
    nav.replaceChildren(...pages.map(name => {
      const count = name === "复习与错题" ? plan(state, Date.now()).due.length + (cards?.remaining ?? 0) : 0;
      const item = button(name + (count ? " · " + count : ""), () => open(name), "tab");
      if (name === current) item.setAttribute("aria-current", "page");
      return item;
    }));
    if (!poll) root.scrollIntoView({ block: "start", behavior: "instant" });
  }
  function open(page: Page) {
    if (busy) return;
    dailyActive = false;
    current = page;
    root.scrollIntoView({ block: "start", behavior: "instant" });
    if (page === "今日计划") home();
    if (page === "学习路线") path();
    if (page === "复习与错题") reviews();
    if (page === "实验室") { clear(); renderLab(main); }
  }
  function problem(error: unknown, retry: Action) {
    const alert = el("div", "fd-error");
    alert.setAttribute("role", "alert");
    alert.append(el("span", "", error instanceof Error ? error.message : "读写学习记录失败。"), button("重试", () => { alert.remove(); retry(); }));
    main.prepend(alert);
  }
  async function readCards(prepare = false) {
    try {
      cards = await ctx.call<CardQueue | null>("daily-queue", { prepare });
      libraryFailed = false;
    } catch {
      cards = null;
      libraryFailed = true;
    }
  }
  async function load(begin = false) {
    if (busy) return;
    busy = true;
    try {
      const [result, history] = await Promise.all([
        ctx.call<Snapshot>("snapshot"), ctx.call<NativeSignal[]>("study-signals"), readCards(begin || launch.requested),
      ]);
      if (signal.aborted) return;
      state = result;
      if (state.profile.luna) showModel();
      signals = history;
      day = new Date().toDateString();
      if (begin || launch.requested) {
        launch.requested = false;
        dispatch();
      } else if (current === "复习与错题") reviews();
      else home();
    } catch (error) {
      if (!signal.aborted) problem(error, () => load(begin));
    } finally { busy = false; }
  }
  const begin = () => {
    if (!dailyActive && !busy) void load(true);
  };
  launch.begin = begin;
  async function advanceDay() {
    if (busy || signal.aborted) return;
    if (day !== new Date().toDateString()) return load(true);
    busy = true;
    try {
      const [latest] = await Promise.all([ctx.call<Snapshot>("snapshot").catch(() => null), readCards(true)]);
      if (latest) state = latest;
      if (!signal.aborted) dispatch();
    } finally { busy = false; }
  }
  function tutorButtons(s: Skill, mistake?: Entry) {
    const buttons = group();
    if (ctx.app.openDraft) {
      const open = (mode: "tutor" | "practice") => openStudySession(ctx, mode, s, state.progress[s.id], mistake,
        state.memory?.skills.find(item => item.skillId === s.id));
      buttons.append(button("请 AI 讲解", () => open("tutor"), "plain"), button("去 Practice 练习", () => open("practice"), "plain"));
    }
    return buttons;
  }

  function configure() {
    clear();
    const form = el("form", "fd-panel fd-narrow");
    const minutes = el("input", "fd-input");
    minutes.type = "number"; minutes.min = "15"; minutes.max = "720";
    minutes.required = true; minutes.value = String(state.profile.minutes);
    const term = el("input", "fd-input");
    term.type = "date"; term.required = true; term.value = state.profile.term;
    const a = el("label", "", "每天可用时间（分钟）"), b = el("label", "", "开课日期");
    a.append(minutes); b.append(term);
    const save = el("button", "fd-btn primary", "保存计划");
    const cancel = button("取消", home);
    const luna = el("input", "fd-luna-toggle");
    luna.type = "checkbox"; luna.checked = !!state.profile.luna;
    const toggle = el("label", "fd-row");
    toggle.append(luna, el("strong", "", "自动分析作答"));
    const every = el("input", "fd-all-answers"), sessions = el("input", "fd-native-answers");
    every.type = sessions.type = "checkbox";
    every.checked = !!state.profile.everyAnswer;
    sessions.checked = !!state.profile.sessions;
    const coverage = el("label", "fd-row"), native = el("label", "fd-row");
    coverage.append(every, el("span", "", "每次提交都分析，包括直接答对的题"));
    native.append(sessions, el("span", "", "分析教学、基础辅导和 Practice 中可识别的新作答"));
    every.disabled = sessions.disabled = !luna.checked;
    luna.onchange = () => {
      every.disabled = sessions.disabled = !luna.checked;
      if (luna.checked) showModel();
    };
    const preview = el("div");
    preview.setAttribute("role", "status");
    const test = button("用示例测试分析", async () => {
      showModel();
      test.disabled = true;
      const here = content.signal;
      preview.replaceChildren(line("正在分析示例，不写入作答记录…"));
      const info = await ctx.call<Diagnosis | null>("preview-analysis").catch(() => null);
      if (signal.aborted || here.aborted) return;
      if (info) {
        preview.replaceChildren(formatted("fd-prose", "示例题目　$10^{-4}$"),
          line("示例思路 · 分母是 10000，所以把 1 的小数点向左移了三位，得到 0.001。"),
          diagnosisBox(info, skillById.get("powers")!, true));
      } else {
        test.disabled = false;
        preview.replaceChildren(line("未取得分析。请检查 ChatGPT 连接、订阅额度和允许后台使用的设置。仍可本地判分。"));
      }
    });
    form.append(title("调整学习计划"), a, b, line("复习占用当天的学习时间。开课后仍会继续安排到期复测。"), toggle,
      coverage, native,
      line("开启后，ChatGPT 订阅会处理当前题目、作答、附带思路和可用的参考解法。Luna 处理简答，" +
        advisorName(advisorFor("步骤")) + " 核对书面思路。每次分析可能占用订阅额度。"),
      line("取消每次分析后，仅自动检查错题和附有思路的题。会话分析单独控制，不补发旧聊天。关闭自动分析仍可手动求助。"),
      group(test, line("发送一道预设错题，使用一次订阅请求，不计入学习记录。")), preview, group(save, cancel));
    form.onsubmit = async event => {
      event.preventDefault();
      if (busy) return;
      busy = save.disabled = cancel.disabled = true;
      try {
        state = await ctx.call<Snapshot>("configure", { minutes: minutes.valueAsNumber, term: term.value,
          luna: luna.checked, everyAnswer: every.checked, sessions: sessions.checked });
        if (!signal.aborted) home();
      } catch (error) {
        if (!signal.aborted) problem(error, () => form.requestSubmit());
      } finally { busy = save.disabled = cancel.disabled = false; }
    };
    main.append(form);
  }

  function home() {
    dailyActive = false;
    clear(home);
    const today = agenda();
    const { next, days, focus, coding, due, repairs, diagnostics, completed, cardCount, timeUp } = today;
    const intro = el("section", "fd-hero");
    const copy = el("div");
    const heading = next?.type === "card" ? next.label : next?.mode === "diagnostic" && !state.history.length ? "找到你的起点" : next ? topic(next.step)
      : timeUp ? "今天的学习时间已用完" : "今日安排已完成";
    const detail = !next ? "已保存今天的记录。下次开始时，会先检查新到期的内容。"
      : next.type === "card" ? "先在心里回忆，再翻面评分。系统会安排下一题。"
      : next.mode === "diagnostic" ? "从基础数学、C、Linux 和 Python 找到起点。遇到不会的题可以跳过并查看讲解。"
      : next.label + " · " + (next.mode === "review" ? "先独立作答，检验上次学过的内容。" : "根据先修关系和最近的独立作答选题。");
    const date = new Date().toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" });
    const actions = group();
    if (next) actions.append(button(completed ? "继续今日学习  →" : "开始今日学习  →", begin, "primary"));
    actions.append(button("选择练习主题", () => open("学习路线"), "plain"), button("学习图谱", openGraph, "plain"));
    copy.append(el("div", "fd-kicker", date + (days > 0 ? "   /   距开课 " + days + " 天" : "   /   学期训练")),
      el("h1", "", heading), el("p", "", detail), actions);
    const summary = el("aside", "fd-summary");
    summary.append(metric(String(state.today.count), "今日答题"), metric(String(state.today.independentCorrect), "独立答对"),
      metric(String(cards?.todayCount ?? 0), "卡片评分"), metric(String(Math.floor(today.elapsed / 60_000)) + " 分", "已用时间"));
    intro.append(copy, summary);
    const head = group(title("今日安排"), button(state.profile.minutes + " 分钟 · 调整", configure, "plain"));
    head.classList.add("spread");
    const list = el("ol", "fd-panel fd-list");
    function block(label: string, description: string, total: number) {
      const row = el("li", "fd-block");
      row.append(el("strong", "", label), line(description), tag(total ? (timeUp ? "待续 " : "剩余 ") + total : "✓"));
      list.append(row);
    }
    if (cardCount || due.length || repairs) {
      block("记忆与复测", [cardCount && cardCount + " 张卡片", due.length && due.length + " 项技能到期",
        repairs && repairs + " 项会话复测"].filter(Boolean).join(" · "), cardCount + due.length + repairs);
    }
    if (today.corrections) block("针对性巩固", "根据最近的作答，单独检验可能卡住的步骤", today.corrections);
    if (diagnostics) block("起点诊断", "每个知识点只测一次，数学题会计入热身", diagnostics);
    block("数学热身", "混合练习，优先巩固最近出错的知识点", today.warmLeft);
    block("概念与推导", focus.title, today.mathLeft);
    block("编程练习", coding.title, today.codeLeft);
    main.append(intro);
    const trend = state.memory?.trends[0], habit = state.memory?.habits[0];
    if (trend || habit) {
      const patterns = el("section", "fd-panel");
      patterns.append(title("最近的学习规律"));
      if (trend) patterns.append(line(topic({ skillId: trend.skillId, kind: "standard" }) + " · " +
        patternLabels[trend.pattern] + " 出现过 " + trend.count + " 次，下次复测会针对这一步。"));
      if (habit) patterns.append(line("常用思路 · " + strategyLabels[habit.strategy] + "，近期有 " + habit.count + " 次作答使用了这个方法。"));
      main.append(patterns);
    }
    main.append(head, list);
    const skillDue = orderedReviews(state).map(s => state.progress[s.id]!.dueAt!).find(at => at > Date.now());
    const upcoming = Math.min(cards?.nextDue ?? Infinity, skillDue ?? Infinity);
    main.append(line((Number.isFinite(upcoming) ? "下次复习 · " + dueLabel(upcoming) + "。 " : "") +
      "每次提交后自动保存并调整后续安排。18-665 和 18-661 共用数学进度。"));
    if (libraryFailed) main.append(group(line("暂时读不到卡片库，仍可继续技能练习。"), button("重新读取", () => load(), "plain")));
  }

  function dailyHeader(label: string) {
    const { completed } = agenda();
    const header = group(tag(label + "  ·  今日已完成 " + completed + " 项"),
      button("暂停学习", () => open("今日计划"), "plain"));
    header.classList.add("spread");
    return header;
  }
  function dispatch() {
    current = "今日计划";
    const { next } = agenda();
    if (!next) { home(); return; }
    dailyActive = true;
    if (next.type === "card") { showCard(next.ticket, next.label); return; }
    const drill = () => start(next.mode, [next.step], next);
    if (!next.lesson) { drill(); return; }
    clear();
    const s = skillById.get(next.step.skillId)!;
    const panel = el("section", "fd-panel fd-narrow");
    panel.append(dailyHeader(next.label), el("h1", "", s.title), ...lesson(s),
      group(button("合上例题，开始练习  →", drill, "primary")), tutorButtons(s));
    main.append(panel);
  }

  function showCard(ticket: CardTicket, label: string) {
    clear();
    const panel = el("section", "fd-panel fd-narrow");
    // Apply the new typesetting to unedited legacy concept cards in memory.
    const id = skills.find(s => s.title === ticket.propositionName)?.id ?? "";
    const prompt = formatted("fd-question", factMath(id, "question", ticket.question), true);
    const reveal = button("显示答案", flip, "primary");
    const began = performance.now();
    const requestId = crypto.randomUUID();
    const ticketId = ticket.id;
    panel.append(dailyHeader(label), line("先在心里作答，再核对答案。"), prompt, group(reveal));
    main.append(panel);
    reveal.focus({ preventScroll: true });

    async function flip() {
      if (busy) return;
      busy = reveal.disabled = true;
      try {
        const { answer, intervals } = await ctx.call<{ answer: string; intervals: Record<number, number> }>("reveal-review", { ticketId });
        if (signal.aborted) return;
        const ratings = group();
        const interval = (ms: number) => ms >= 86_400_000 ? Math.round(ms / 86_400_000) + " 天"
          : ms >= 3_600_000 ? Math.round(ms / 3_600_000) + " 小时" : Math.max(1, Math.round(ms / 60_000)) + " 分钟";
        ["忘记", "困难", "记得", "轻松"].forEach((name, i) => {
          const rating = i + 1;
          ratings.append(button(name + " · " + interval(intervals[rating]!), () => rate(rating, ratings)));
        });
        panel.replaceChildren(dailyHeader(label), prompt, formatted("fd-example", factMath(id, "answer", answer)),
          line("刚才回忆得怎么样？评分后自动继续。"), ratings);
      } catch (error) {
        if (!signal.aborted) problem(error, advanceDay);
      } finally { busy = false; }
    }
    async function rate(rating: number, ratings: HTMLElement, elapsedMs = Math.min(86_400_000, Math.max(1, Math.round(performance.now() - began)))) {
      if (busy) return;
      busy = true;
      ratings.querySelectorAll("button").forEach(b => { b.disabled = true; });
      try {
        await ctx.call("rate-review", { ticketId, rating, requestId, elapsedMs });
      } catch (error) {
        if (!signal.aborted) {
          problem(error, () => rate(rating, ratings, elapsedMs));
          panel.append(button("刷新今日安排", advanceDay, "plain"));
        }
        return;
      } finally { busy = false; }
      await advanceDay();
    }
  }

  function skillRow(skill: Skill, suffix?: string) {
    const p = state.progress[skill.id]!;
    const row = button("", () => skillPage(skill), "list-item skill");
    row.append(el("strong", "", skill.title), line(suffix ?? skill.courses.join("  /  ")), tag(level(p)), el("span", "fd-arrow", "→"));
    return row;
  }
  function path() {
    clear();
    const filters = group(...["全部", "18-665", "18-661", "18-613"].map(id => {
      const filter = button(id, () => { course = id; path(); }, course === id ? "active" : "");
      filter.setAttribute("aria-pressed", String(course === id));
      return filter;
    }));
    main.append(group(el("h1", "", "学习路线"), button("学习图谱", openGraph)),
      line("同一个知识点只记录一次。选择一项查看先修要求、例题和掌握依据。"), filters);
    const groups = ["数学基础", "微积分、线性代数与概率", "C 与计算机系统", "Python 与 NumPy"];
    groups.forEach((label, i) => {
      const subset = skills.filter(s => (course === "全部" || s.courses.includes(course)) &&
        (s.foundation ? 0 : s.track === "math" ? 1 : s.track === "systems" ? 2 : 3) === i);
      if (!subset.length) return;
      const list = el("div", "fd-panel fd-list");
      for (const s of subset) {
        const gap = missing(state, s);
        list.append(skillRow(s, gap.length ? "建议先学 · " + gap.map(g => g.title).join("、") : undefined));
      }
      main.append(title(label), list);
    });
  }

  function skillPage(s: Skill) {
    clear();
    const p = state.progress[s.id]!;
    const req = s.prereqs.map(id => skillById.get(id)!);
    const panel = el("section", "fd-panel");
    panel.append(group(tag(level(p)), line(s.courses.join("   /   "))), el("h1", "", s.title));
    if (req.length) panel.append(group(line("先修"), ...req.map(r => button(r.title + ((state.progress[r.id]!.level ?? 0) >= 3 ? " ✓" : ""), () => skillPage(r), "plain"))));
    panel.append(...lesson(s));
    const drills = (kind: Kind) => () => start("practice", practice(s.id, kind));
    panel.append(group(button("开始练习 · 5 题", drills("standard"), "primary"), button("辨析概念", drills("explain")), button("挑战变式", drills("transfer"))));
    panel.append(tutorButtons(s));
    const metrics = el("div", "fd-stats");
    metrics.append(metric(String(p.distinct) + " / " + (s.foundation ? 30 : 5), "独立答对的不同题面"),
      metric(percent(p.accuracy), "最近独立正确率"), metric(seconds(p.baselineMs), "个人速度基线"), metric(seconds(p.recentMs), "近期耗时中位数"));
    main.append(group(button("← 返回", () => open(current), "plain")), panel, title("掌握依据"), metrics,
      line("理解题 " + (p.understood ? "✓" : "待通过") + "　迁移题 " + (p.transferred ? "✓" : "待通过") +
        "　已通过的延迟复测 " + (p.retentionDays.map(day => "第 " + day + " 天").join("、") || "暂无")),
      line((s.foundation ? "L4 需要 30 个独立答对的不同题面，最近 20 次独立作答正确率至少 95%，速度达到个人基线。" :
        "L4 需要 5 个独立答对的不同题面，近期独立正确率至少 80%。") + "还要独立答对理解和迁移题。L5 要在第 7 天或更晚通过迁移复测。"),
      line("下次复习 · " + dueLabel(p.dueAt)));
    if (s.track !== "math") main.append(button("打开编程实验室 →", () => open("实验室")));
  }

  function reviews() {
    clear(reviews);
    const due = reviewSteps(state, Date.now());
    const ordered = orderedReviews(state);
    const header = group(el("h1", "", "复习时间表"));
    if (agenda().next) header.append(button("继续今日学习  →", begin, "primary"));
    main.append(header);
    if (cards) main.append(line("卡片库 · 今日已评 " + cards.todayCount + " 次，当前可学 " + cards.remaining + " 张。卡片按 FSRS 独立安排，评分后自动更新。"));
    main.append(title("技能复测"), line("按艾宾浩斯遗忘曲线的思路，先密后疏。答错或用提示，10 分钟后重试。提前练习不会推迟复测。"));
    if (due.length) main.append(group(button("只练到期技能 · " + due.length + " 题", () => start("review", due))));
    const intervals = el("div", "fd-intervals");
    for (const label of ["20 分钟", "1 天", "3 天", "7 天", "14 天", "30 天", "长期"]) intervals.append(el("span", "", label));
    main.append(intervals);
    if (!ordered.length) main.append(line("还没有复习任务。完成第一道题后，这里会显示具体时间。"), button("开始答题", () => open("今日计划")));
    else {
      const list = el("div", "fd-panel fd-list");
      for (const s of ordered) {
        const p = state.progress[s.id]!;
        const when = dueLabel(p.dueAt);
        const label = (p.stage === 0 ? "重试" : "复测") + " · " + when;
        list.append(skillRow(s, label));
      }
      main.append(list);
    }
    main.append(title("错题与提示记录"), line("最近 40 次需要帮助的作答。合上解析后，试一道考查相同概念的变式。"));
    if (!state.mistakes.length) main.append(line("暂无记录。"));
    for (const a of state.mistakes) {
      const item = el("details", "fd-panel fd-mistake");
      const summary = el("summary", "", skillById.get(a.skillId)!.title + "　·　" + (a.error ?? "使用提示") + "　" + stamp(a.at));
      item.append(summary);
      item.ontoggle = () => {
        if (!item.open || !item.isConnected) return;
        item.ontoggle = null;
        const s = skillById.get(a.skillId)!;
        item.append(formatted("fd-question", exerciseMath(s, a.prompt, true)), response(s, a, false), response(s, a, true),
          evaluation(a), formatted("fd-prose", exerciseMath(s, a.explanation)),
          button("再练一道", () => start(a.checkpoint ? "correction" : "practice", [another(a)])), tutorButtons(s, a));
      };
      main.append(item);
    }
    main.append(title("最近作答"));
    for (const a of state.history) {
      const label = stamp(a.at) + "　" + topic(a) + "　" +
        (a.correct ? a.hinted ? "提示后答对" : "独立答对" : "待巩固") + "　" + seconds(a.elapsedMs);
      if (!a.work && !a.diagnosis) { main.append(line(label)); continue; }
      const item = el("details", "fd-mistake");
      item.append(el("summary", "fd-muted", label + " · 查看思路与反馈"));
      item.ontoggle = () => {
        if (!item.open || !item.isConnected) return;
        item.ontoggle = null;
        const skill = skillById.get(a.skillId)!;
        item.append(formatted("fd-question", exerciseMath(skill, a.prompt, true)), response(skill, a, false), evaluation(a));
      };
      main.append(item);
    }
  }

  function start(mode: Submission["mode"], tasks: Task[], daily?: DailyStep) {
    let index = 0;
    const completed: Entry[] = [];
    function next() {
      const step = tasks[index];
      if (!step) {
        clear();
        const good = completed.filter(a => a.correct && !a.hinted).length;
        const box = el("section", "fd-panel fd-narrow");
        box.append(tag(modeName[mode]), el("h1", "", "本轮完成"), el("p", "fd-prose", completed.length + " 题中有 " + good + " 题独立答对。"));
        const weak = [...new Set(completed.filter(a => !a.correct || a.hinted).map(a => a.skillId))];
        for (const id of weak) box.append(skillRow(skillById.get(id)!, "查看讲解与先修知识"));
        box.append(group(button("查看今日计划", () => open("今日计划"), "primary"), button("复习时间表", () => open("复习与错题"))));
        main.append(box);
        return;
      }
      clear();
      const s = skillById.get(step.skillId)!;
      const { seed, q } = step.seed === undefined ? variant(step, state, Math.floor(Math.random() * 1_000_000) + 1)
        : { seed: step.seed, q: questionFor(step, step.seed) };
      const wrap = el("section", "fd-narrow");
      const panel = el("form", "fd-panel fd-drill");
      const exit = button(daily ? "暂停学习" : "结束本轮", () => { if (!busy) open(current); }, "plain");
      const top = group(tag(daily ? daily.label + "  ·  今日已完成 " + agenda().completed + " 项"
        : modeName[mode] + "   " + (index + 1) + " / " + tasks.length), exit);
      top.classList.add("spread");
      const progress = el("progress"); progress.max = tasks.length; progress.value = index;
      progress.setAttribute("aria-label", "本轮已完成题数");
      if (daily) {
        progress.max = state.profile.minutes * 60_000;
        progress.value = agenda().elapsed;
        progress.setAttribute("aria-label", "今日已用学习时间");
      }
      const prompt = formatted("fd-question", exerciseMath(s, q.prompt, true), true);
      prompt.setAttribute("aria-label", q.prompt);
      prompt.id = "fd-question";
      panel.append(line((step.kind === "transfer" ? "陌生情境" : topic(step)) + "   /   " + kindName[step.kind]), prompt);
      const input = el("input", "fd-input");
      input.setAttribute("aria-labelledby", prompt.id);
      input.autocomplete = "off"; input.maxLength = 128;
      input.placeholder = "整数、小数、分数、百分数或科学计数法";
      const answers = el("div", "fd-answers");
      if (q.choices) {
        for (const choice of q.choices) {
          const label = el("label", "fd-choice"), radio = el("input");
          radio.type = "radio"; radio.name = "choice"; radio.value = choice; radio.required = true;
          label.append(radio, formatted("", exerciseMath(s, choice))); answers.append(label);
        }
      } else {
        input.required = true;
        answers.append(input);
      }
      const submit = el("button", "fd-btn primary", "提交答案");
      const hintText = formatted("fd-example", exerciseMath(s, q.hint));
      hintText.hidden = true;
      let hinted = false;
      const hint = button("看提示", () => { hinted = true; hintText.hidden = false; hint.disabled = true; });
      const skip = button("暂时不会", () => send(""), "plain");
      const controls = group(submit, hint, skip);
      const work = el("details", "fd-work");
      const draft = el("textarea", "fd-input");
      draft.rows = 3; draft.maxLength = 1200;
      draft.setAttribute("aria-label", "我的解题思路");
      draft.placeholder = "写到哪一步都可以。例如，我知道要取倒数，但不确定小数点该往哪边移。";
      const advice = el("div");
      advice.setAttribute("role", "status");
      const check = button("帮我看思路", checkWork);
      check.disabled = true;
      let checked = "", checking = false;
      work.ontoggle = () => { if (work.open) { showModel(); draft.focus({ preventScroll: true }); } };
      draft.oninput = () => {
        check.disabled = !draft.value.trim() || draft.value.trim() === checked;
        advice.replaceChildren();
      };
      work.append(el("summary", "", "写下思路（选填）"), draft,
        group(check, line("检查已写的步骤，给一个提示。")),
        line("检查时会把本题和思路发给 ChatGPT，可能占用订阅额度。看到提示后再提交，会记为辅助作答。"), advice);
      const here = content.signal;
      async function checkWork() {
        const text = draft.value.trim();
        if (!text || busy || checking || checked === text) return;
        checking = check.disabled = submit.disabled = skip.disabled = draft.readOnly = true;
        advice.replaceChildren(line(advisorName(advisorFor(text)) + " 正在核对这一步…"));
        try {
          const result = await ctx.call<Diagnosis | null>("check-work", {
            skillId: s.id, kind: step!.kind, seed, checkpoint: step!.checkpoint, work: text,
          }).catch(() => null);
          if (signal.aborted || here.aborted) return;
          if (result) {
            checked = text;
            hinted = true;
            advice.replaceChildren(diagnosisBox(result, s), line("还没有提交。可以继续推导，或补充步骤后再检查。"));
          } else {
            advice.replaceChildren(line("这次没能取得合适的提示。思路已保留，没有记分。可以重试或看本题提示。"));
          }
        } finally {
          checking = submit.disabled = skip.disabled = draft.readOnly = false;
          check.disabled = checked === text;
        }
      }
      const note = state.profile.luna ? (state.profile.everyAnswer ? "提交后会自动分析本题并更新学习图谱。"
        : "答错或附有思路时，会自动分析这次作答。") : "提交后，思路随作答保存在本机。";
      panel.append(answers, work, hintText, controls, line("看过提示的题会单独记录。" + note));
      wrap.append(top, progress, panel); main.append(wrap);
      if (!q.choices) input.focus({ preventScroll: true });
      const began = performance.now();
      const id = crypto.randomUUID();
      panel.onsubmit = event => {
        event.preventDefault();
        const value = q.choices ? new FormData(panel).get("choice")?.toString() : input.value;
        if (checking || !value?.trim()) return;
        if (!q.choices && numericComparison(q.answer, value) === "invalid") {
          input.setCustomValidity("请在这里填数值。推导或不确定的地方可以写进「写下思路」，再点「帮我看思路」。");
          input.oninput = () => input.setCustomValidity("");
          input.reportValidity();
          return;
        }
        void send(value);
      };
      async function send(value: string, retry?: Submission) {
        if (busy) return;
        busy = true;
        const data: Submission = retry ?? {
          id, skillId: s.id, mode, kind: step!.kind, seed, input: value, hinted,
          checkpoint: step!.checkpoint, work: draft.value.trim() || undefined,
          elapsedMs: Math.min(86_400_000, Math.max(1, Math.round(performance.now() - began))),
        };
        panel.querySelectorAll("button,input,textarea").forEach(node => node.setAttribute("disabled", ""));
        exit.disabled = true;
        try {
          const result = await ctx.call<{ row: Entry; state: Snapshot; analyzing: boolean }>("answer", data);
          if (signal.aborted) return;
          state = result.state;
          const a = result.row;
          completed.push(a);
          index++;
          progress.value = daily ? agenda().elapsed : index;
          const p = state.progress[s.id]!;
          const label = !a.correct ? "需要巩固" : a.hinted ? "提示后答对" : "独立答对";
          const feedback = el("div", a.correct && !a.hinted ? "fd-good" : "fd-retry");
          feedback.setAttribute("role", "status");
          const assessment = evaluation(a);
          feedback.append(title(label + "  ·  " + seconds(a.elapsedMs)), response(s, a, false),
            response(s, a, true), assessment, formatted("fd-prose", exerciseMath(s, a.explanation)));
          if (result.analyzing) {
            const pending = line("已记分。" + advisorName(advisorFor(a.work)) + " 正在分析，可以继续做题。");
            assessment.append(pending);
            void ctx.call<Diagnosis | null>("analysis", { id: a.id }).catch(() => null).then(info => {
              if (signal.aborted) return;
              if (!info) {
                pending.textContent = "这次未获得模型分析，已保留本地判分。";
                return;
              }
              // Other questions may have finished while the model was working.
              // Patch only the matching attempt, never replace a newer snapshot.
              for (const item of [a, state.progress[a.skillId]?.last, ...state.history, ...state.mistakes]) {
                if (item?.id === a.id) item.diagnosis = info;
              }
              if (!here.aborted) assessment.replaceWith(evaluation(a));
              const before = state;
              void ctx.call<Snapshot>("snapshot").then(latest => {
                if (state !== before || signal.aborted) return;
                state = latest;
                if (here.aborted) refresh?.();
              }).catch(() => {});
            });
          }
          if (a.error) feedback.append(line("复习重点 · " + a.error));
          feedback.append(line(a.checkpoint ? "本题只检查一个步骤，不改变整项技能的复测时间。"
            : level(p) + "　·　" + (p.stage === 0 ? "重试 " : "下次复习 ") + dueLabel(p.dueAt)));
          const advance = daily ? button("继续今日学习  →", advanceDay, "primary")
            : button(index < tasks.length ? "下一题  →" : "本轮结果  →", next, "primary");
          const buttons = group(advance);
          if (!a.correct || a.hinted) {
            buttons.append(button("加练一道变式", () => {
              tasks.splice(index, 0, another(a));
              next();
            }));
            const details = el("details", "fd-example");
            details.append(el("summary", "", "回到基础讲解"), ...lesson(s));
            feedback.append(details);
            buttons.append(tutorButtons(s, a));
          }
          panel.onsubmit = event => event.preventDefault();
          panel.replaceChildren(prompt, feedback, buttons);
          advance.focus({ preventScroll: true });
        } catch (error) {
          if (!signal.aborted) problem(error, () => send(value, data));
        } finally { busy = exit.disabled = false; }
      }
    }
    if (tasks.length) next(); else open("复习与错题");
  }

  main.append(line("正在读取本机学习记录…"));
  void load();
  // Refresh due dates in place without interrupting a learner typing an answer.
  let dueCount = 0;
  const tick = win.setInterval(() => {
    if (!refresh || busy || signal.aborted || !state) return;
    const today = new Date().toDateString();
    const count = plan(state, Date.now()).due.length;
    if (day !== today || (cards?.nextDue ?? Infinity) <= Date.now()) void load();
    else if (dueCount !== count) { dueCount = count; refresh(); }
  }, 15_000);
  return () => {
    if (launch.begin === begin) launch.begin = undefined;
    content.abort();
    win.clearInterval(tick);
    root.remove();
  };
}
