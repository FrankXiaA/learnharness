import type { PluginFrontendContext } from "learnharness-plugin-api";
import { question, similar, skills, type Kind, type Skill } from "./bank.ts";
import { renderLab } from "./lab.ts";
import {
  diagnostic, missing, orderedReviews, plan, practice, reviewSteps, skillById, variant, warmup,
  type Entry, type Evidence, type Snapshot, type Step, type Submission,
} from "./plan.ts";

const modeName = { diagnostic: "起点诊断", warmup: "数学热身", review: "到期复习", practice: "专项练习" };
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
  ctx.registerView({ id: "today", name: "Foundations · 基础训练", mount: (container, signal) => mount(ctx, container, signal) });
  ctx.registerAction({ id: "open", name: "基础训练", run: () => ctx.app.openView("today") });
  ctx.placeAction({ id: "sidebar", actionId: "open", location: "sidebar" });
}

function mount(ctx: PluginFrontendContext, container: HTMLElement, signal: AbortSignal) {
  const doc = container.ownerDocument;
  const win = doc.defaultView!;
  function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  }
  const line = (text: string) => el("p", "fd-muted", text);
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
  let state: Snapshot;
  let current: Page = "今日计划";
  let busy = false;
  let refresh: Action | undefined;
  let course = "全部";
  let generation = 0;
  function clear(poll?: Action) {
    generation++;
    refresh = poll;
    main.replaceChildren();
    nav.replaceChildren(...pages.map(name => {
      const count = name === "复习与错题" ? plan(state, Date.now()).due.length : 0;
      const item = button(name + (count ? " · " + count : ""), () => open(name), "tab");
      if (name === current) item.setAttribute("aria-current", "page");
      return item;
    }));
    if (!poll) root.scrollIntoView({ block: "start", behavior: "instant" });
  }
  function open(page: Page) {
    if (busy) return;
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
  async function load() {
    const revision = generation;
    try {
      const result = await ctx.call<Snapshot>("snapshot");
      if (signal.aborted || generation !== revision) return;
      state = result;
      home();
    } catch (error) {
      if (!signal.aborted && generation === revision) problem(error, load);
    }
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
    form.append(title("调整学习计划"), a, b, line("复习占用当天的学习时间。开课后仍会继续安排到期复测。"), group(save, cancel));
    form.onsubmit = async event => {
      event.preventDefault();
      if (busy) return;
      busy = save.disabled = cancel.disabled = true;
      try {
        state = await ctx.call<Snapshot>("configure", { minutes: minutes.valueAsNumber, term: term.value });
        if (!signal.aborted) home();
      } catch (error) {
        if (!signal.aborted) problem(error, () => form.requestSubmit());
      } finally { busy = save.disabled = cancel.disabled = false; }
    };
    main.append(form);
  }

  function home() {
    clear(home);
    const now = Date.now();
    const { due, days, minutes, focus, coding, paper } = plan(state, now);
    const left = state.remaining.length;
    const next = orderedReviews(state)[0];
    const warm = warmup(state, now);
    // The queue is re-ranked from current evidence, so keep the newly due
    // items at the front even when resuming a partly finished warmup.
    const remainingWarmup = warm.slice(0, warm.length - (state.today.warmup % warm.length));
    const test = () => start("diagnostic", state.remaining.map(skillId => ({ skillId, kind: "standard" })));
    const recap = () => start("review", reviewSteps(state, Date.now()));
    const warmStart = () => start("warmup", remainingWarmup);
    const intro = el("section", "fd-hero");
    const copy = el("div");
    const heading = due.length ? due.length + " 项到期复习" : left ? "找到你的起点" : "今天练习" + focus.title;
    const detail = due.length ? "先独立回忆，再看解析。最早到期的是「" + due[0]!.title + "」。"
      : left ? "先试试基础数学、C、Linux 和 Python。不限时，遇到不会的题可以跳过并查看讲解。"
      : "按先修关系和最近的独立作答推荐。先理解原理，再做变式。";
    const cta = due.length ? button("开始复习  →", recap, "primary")
      : left ? button((left === diagnostic.length ? "开始诊断" : "继续诊断") + "  ·  " + left + " 题  →", test, "primary")
      : button("进入学习  →", () => skillPage(focus), "primary");
    const date = new Date(now).toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" });
    copy.append(el("div", "fd-kicker", date + (days > 0 ? "   /   距开课 " + days + " 天" : "   /   学期训练")),
      el("h1", "", heading), el("p", "", detail), group(cta, button("选择练习主题", () => open("学习路线"), "plain")));
    const summary = el("aside", "fd-summary");
    summary.append(metric(String(state.today.count), "今日作答"), metric(String(state.today.independentCorrect), "独立答对"),
      metric(String(skills.filter(s => (state.progress[s.id]!.level ?? 0) >= 3).length) + " / " + skills.length, "达到 L3 及以上"),
      metric(String(due.length), "待复习"));
    intro.append(copy, summary);
    const head = group(title("今日安排"), button(state.profile.minutes + " 分钟 · 调整", configure, "plain"));
    head.classList.add("spread");
    const list = el("div", "fd-panel fd-list");
    function block(n: number, label: string, description: string, action: Action) {
      const row = button("", action, "list-item");
      row.append(el("span", "fd-time", minutes[n] + " 分钟"), el("strong", "", label), line(description), el("span", "fd-arrow", "→"));
      list.append(row);
    }
    block(0, "数学热身", (state.history.length ? "按薄弱项、复习时间和近期练习选题" : "混合练习各项数学基础") +
      " · " + (remainingWarmup.length < warm.length ? "剩余 " : "") + remainingWarmup.length + " 题", warmStart);
    block(1, "概念学习", focus.title, () => skillPage(focus));
    block(2, "纸笔推导", paper.title + " · 先写步骤，再提交结果", () => start("practice", practice(paper.id, "explain")));
    block(3, "编程练习", coding.title + " · 读代码并预测结果", () => skillPage(coding));
    block(4, "复测与回顾", due.length ? due.length + " 个知识点已到期" : next ? "下次复习 · " + dueLabel(state.progress[next.id]!.dueAt) : "先答一题，生成复习时间表", () => open("复习与错题"));
    main.append(intro, head, list);
    if (due.length && left) main.append(button("继续起点诊断 · 剩余 " + left + " 题", test));
    main.append(line("18-665 和 18-661 共用数学进度，18-613 侧重 C 与系统。18-989 不安排专项预习。"));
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
    main.append(el("h1", "", "学习路线"), line("同一个知识点只记录一次。选择一项查看先修要求、例题和掌握依据。"), filters);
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
    panel.append(el("p", "fd-prose", s.lesson), el("p", "fd-example", s.example));
    const drills = (kind: Kind) => () => start("practice", practice(s.id, kind));
    panel.append(group(button("开始练习 · 5 题", drills("standard"), "primary"), button("辨析概念", drills("explain")), button("挑战变式", drills("transfer"))));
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
    if (due.length) header.append(button("开始复习 · " + due.length + " 题", () => start("review", due), "primary"));
    main.append(header, line("按艾宾浩斯遗忘曲线的思路，先密后疏。答错或用提示，10 分钟后重试。提前练习不会推迟复测。"));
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
      item.append(summary, el("p", "fd-question", a.prompt), line("作答 " + (a.input || "暂时不会") + "　答案 " + a.answer),
        el("p", "", a.explanation), button("再练一道", () => start("practice", [{ skillId: a.skillId, seed: similar(a.skillId, a.seed, a.kind), kind: a.kind }])));
      main.append(item);
    }
    main.append(title("最近作答"));
    for (const a of state.history) main.append(line(stamp(a.at) + "　" + skillById.get(a.skillId)!.title + "　" +
      (a.correct ? a.hinted ? "提示后答对" : "独立答对" : "待巩固") + "　" + seconds(a.elapsedMs)));
  }

  function start(mode: Submission["mode"], tasks: Task[]) {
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
        : { seed: step.seed, q: question(step.skillId, step.seed, step.kind) };
      const wrap = el("section", "fd-narrow");
      const panel = el("form", "fd-panel fd-drill");
      const exit = button("结束本轮", () => { if (!busy) open(current); }, "plain");
      const top = group(tag(modeName[mode] + "   " + (index + 1) + " / " + tasks.length), exit);
      top.classList.add("spread");
      const progress = el("progress"); progress.max = tasks.length; progress.value = index;
      progress.setAttribute("aria-label", "本轮已完成题数");
      const prompt = el("h1", "fd-question", q.prompt);
      prompt.id = "fd-question";
      panel.append(line((step.kind === "transfer" ? "陌生情境" : s.title) + "   /   " + kindName[step.kind]), prompt);
      const input = el("input", "fd-input");
      input.setAttribute("aria-labelledby", prompt.id);
      input.autocomplete = "off"; input.maxLength = 128;
      input.placeholder = "输入整数、小数或分数，例如 3/4";
      const answers = el("div", "fd-answers");
      if (q.choices) {
        for (const choice of q.choices) {
          const label = el("label", "fd-choice"), radio = el("input");
          radio.type = "radio"; radio.name = "choice"; radio.value = choice; radio.required = true;
          label.append(radio, el("span", "", choice)); answers.append(label);
        }
      } else {
        input.required = true;
        answers.append(input);
      }
      const submit = el("button", "fd-btn primary", "提交答案");
      const hintText = el("p", "fd-example", q.hint);
      hintText.hidden = true;
      let hinted = false;
      const hint = button("看提示", () => { hinted = true; hintText.hidden = false; hint.disabled = true; });
      const skip = button("暂时不会", () => send(""), "plain");
      const controls = group(submit, hint, skip);
      panel.append(answers, hintText, controls, line("不限时。看过提示的题会单独记录。"));
      wrap.append(top, progress, panel); main.append(wrap);
      if (!q.choices) input.focus({ preventScroll: true });
      const began = performance.now();
      const id = crypto.randomUUID();
      panel.onsubmit = event => {
        event.preventDefault();
        const value = q.choices ? new FormData(panel).get("choice")?.toString() : input.value;
        if (value?.trim()) void send(value);
      };
      async function send(value: string, retry?: Submission) {
        if (busy) return;
        busy = true;
        const data: Submission = retry ?? {
          id, skillId: s.id, mode, kind: step!.kind, seed, input: value, hinted,
          elapsedMs: Math.min(86_400_000, Math.max(1, Math.round(performance.now() - began))),
        };
        panel.querySelectorAll("button,input").forEach(node => node.setAttribute("disabled", ""));
        exit.disabled = true;
        try {
          const result = await ctx.call<{ row: Entry; state: Snapshot }>("answer", data);
          if (signal.aborted) return;
          state = result.state;
          const a = result.row;
          completed.push(a);
          progress.value = ++index;
          const p = state.progress[s.id]!;
          const label = !a.correct ? "需要巩固" : a.hinted ? "提示后答对" : "独立答对";
          const feedback = el("div", a.correct && !a.hinted ? "fd-good" : "fd-retry");
          feedback.setAttribute("role", "status");
          feedback.append(title(label + "  ·  " + seconds(a.elapsedMs)), line("你的答案　" + (a.input || "暂时不会")),
            el("strong", "", "正确答案　" + a.answer), el("p", "fd-prose", a.explanation));
          if (a.error) feedback.append(line("复习重点 · " + a.error));
          feedback.append(line(level(p) + "　·　" + (p.stage === 0 ? "重试 " : "下次复习 ") + dueLabel(p.dueAt)));
          const advance = button(index < tasks.length ? "下一题  →" : "本轮结果  →", next, "primary");
          const buttons = group(advance);
          if (!a.correct || a.hinted) {
            buttons.append(button("加练一道变式", () => {
              tasks.splice(index, 0, { skillId: s.id, kind: a.kind, seed: similar(s.id, a.seed, a.kind) });
              next();
            }));
            const details = el("details", "fd-example");
            details.append(el("summary", "", "回到基础讲解"), el("p", "", s.lesson), el("p", "", s.example));
            feedback.append(details);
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
  let day = new Date().toDateString();
  let dueCount = 0;
  const tick = win.setInterval(() => {
    if (!refresh || busy || signal.aborted || !state) return;
    const today = new Date().toDateString();
    const count = plan(state, Date.now()).due.length;
    if (day !== today) { day = today; void load(); }
    else if (dueCount !== count) { dueCount = count; refresh(); }
  }, 15_000);
  return () => { win.clearInterval(tick); root.remove(); };
}
