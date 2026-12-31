import type { PluginFrontendContext } from "learnharness-plugin-api";
import { skills } from "./bank.ts";
import type { StudyGraph } from "./graph.ts";
import { patternLabels, strategyLabels } from "./memory.ts";

const title = "学习图谱";
const date = (at: number) => new Date(at).toLocaleString("zh-CN", {
  month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
});

export function registerStudyGraph(ctx: PluginFrontendContext): () => void {
  const content = (container: HTMLElement, signal: AbortSignal) => mount(ctx, container, signal);
  const panel = ctx.registerSidePanel({
    id: "study-graph", title,
    mount: (container, { signal }) => content(container, signal),
  });
  function open() {
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 760px)").matches) {
      ctx.ui.openDialog({ title, content }, { signal: ctx.signal });
    } else panel.open();
  }
  ctx.registerAction({ id: "study-graph", name: title, run: open });
  ctx.placeAction({ id: "study-graph", actionId: "study-graph", location: "graph" });
  return open;
}

function mount(ctx: PluginFrontendContext, container: HTMLElement, signal: AbortSignal) {
  const doc = container.ownerDocument;
  function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") {
    const node = doc.createElement(tag);
    node.className = cls;
    node.textContent = text;
    return node;
  }
  function button(label: string, click: () => void, cls = "") {
    const node = el("button", "fd-btn " + cls, label);
    node.type = "button";
    node.onclick = click;
    return node;
  }
  const note = (text: string) => el("p", "fd-muted", text);
  const root = el("div", "lh-foundations fd-study-graph");
  root.lang = "zh-CN";
  const head = el("div", "fd-row spread");
  const reload = button("刷新", load, "plain");
  head.append(el("h2", "", title), reload);
  const status = note("正在读取学习记录…");
  status.setAttribute("role", "status");
  const picker = el("select", "fd-input");
  picker.setAttribute("aria-label", "选择知识点");
  picker.hidden = true;
  const detail = el("div", "fd-graph-detail");
  root.append(head, status, picker, detail);
  container.append(root);
  let graph: StudyGraph;
  let selected = "";
  let revision = 0;
  let render = new AbortController();

  // The activation can outlive both a mounted panel and many selections.
  // Ignore stale fetches and retire only this panel's Markdown widgets.
  async function load() {
    const request = ++revision;
    reload.disabled = true;
    try {
      const result = await ctx.call<StudyGraph>("graph-evidence");
      if (signal.aborted || request !== revision) return;
      graph = result;
      const { memory, nodes, available, total } = graph;
      const matched = nodes.filter(n => n.skillId);
      const connection = !available ? "暂时无法读取原生图谱" : !total ? "原生图谱暂无命题"
        : "关联 " + matched.length + " / " + total + " 条命题";
      status.textContent = "已练 " + memory.skills.length + " / " + skills.length + " 项 · " + connection;
      picker.hidden = false;
      picker.replaceChildren();
      const links = new Map<string, number>();
      for (const { skillId } of matched) if (skillId) links.set(skillId, (links.get(skillId) ?? 0) + 1);
      for (const [track, name] of [["math", "数学"], ["systems", "计算机系统"], ["python", "Python"]] as const) {
        const group = el("optgroup");
        group.label = name;
        for (const skill of skills.filter(s => s.track === track)) {
          const count = memory.skills.find(item => item.skillId === skill.id)?.total;
          const linked = links.get(skill.id);
          const option = el("option", "", [skill.title, count && count + " 次", linked && linked + " 条命题"].filter(Boolean).join(" · "));
          option.value = skill.id;
          group.append(option);
        }
        picker.append(group);
      }
      choose(selected || memory.trends[0]?.skillId || memory.skills[0]?.skillId || matched[0]?.skillId || skills[0]!.id);
    } catch {
      if (!signal.aborted && request === revision) status.textContent = "未能更新学习图谱，请稍后刷新。";
    } finally {
      if (request === revision) reload.disabled = false;
    }
  }

  function choose(id: string, focus = false) {
    const skill = skills.find(s => s.id === id);
    if (!skill) return;
    const expanded = new Set(selected === id ? [...detail.querySelectorAll("details[open]")].map(el => (el as HTMLElement).dataset.fact) : []);
    selected = id;
    picker.value = id;
    render.abort();
    render = new AbortController();
    detail.replaceChildren();
    const info = graph.memory.skills.find(item => item.skillId === id);
    const map = el("div", "fd-skill-map");
    const branch = (label: string, ids: string[]) => {
      if (!ids.length) return;
      const group = el("div", "fd-map-branch");
      group.append(note(label));
      for (const neighbor of ids) {
        const s = skills.find(item => item.id === neighbor)!;
        const m = graph.memory.skills.find(item => item.skillId === neighbor);
        const chip = button(s.title, () => choose(neighbor, true), "fd-map-link");
        if (m?.trends.length) chip.append(el("span", "fd-map-warn", "待巩固"));
        group.append(chip);
      }
      map.append(group);
    };
    branch("先修", skill.prereqs);
    const current = el("div", "fd-map-center");
    const skillTitle = el("h2", "", skill.title);
    skillTitle.tabIndex = -1;
    const review = info?.dueAt == null ? "未安排复测" : info.dueAt <= Date.now() ? "已到期" : "复测 · " + date(info.dueAt);
    current.append(skillTitle, note(review));
    map.append(current);
    branch("后续", skills.filter(s => s.prereqs.includes(id)).map(s => s.id));
    detail.append(map);
    if (focus) {
      skillTitle.focus({ preventScroll: true });
      picker.scrollIntoView({ block: "nearest" });
    }

    if (info) {
      const stats = el("div", "fd-graph-stats");
      for (const [name, count] of [["作答", info.total], ["独立答对", info.independentCorrect],
        ["用过提示", info.hinted], ["答错", info.misses]] as const) {
        const item = el("div");
        item.append(el("strong", "", String(count)), note(name));
        stats.append(item);
      }
      detail.append(stats, note("最近作答 · " + date(info.lastAt)));
      const patterns = el("div", "fd-graph-patterns");
      for (const form of info.forms ?? []) patterns.append(el("p", "fd-map-warn", "常错题型 · " + form.label + " × " + form.count));
      for (const hit of info.trends) patterns.append(el("p", "fd-map-warn", "常见错误 · " + patternLabels[hit.pattern] + " × " + hit.count));
      for (const hit of info.habits) patterns.append(el("p", "", "常用思路 · " + strategyLabels[hit.strategy] + " × " + hit.count));
      if (!patterns.childElementCount) patterns.append(note("近期还没有重复出现的思路或错因。"));
      detail.append(patterns);
    } else detail.append(note("暂无作答。完成这个知识点的练习后，这里会显示你的思路和错因。"));

    if (!graph.available || !graph.total) return;
    const related = graph.nodes.filter(n => n.skillId === id);
    detail.append(el("strong", "", "知识图谱中的命题 · " + related.length));
    if (!related.length) detail.append(note("尚无明确对应这个知识点的命题。"));
    const nodes = new Map(graph.nodes.map(n => [n.id, n]));
    for (const node of related) {
      const card = el("details", "fd-graph-fact");
      card.dataset.fact = node.id;
      card.append(el("summary", "", node.name));
      detail.append(card);
      // Native arguments can depend on several premises jointly. Present
      // those together; curriculum prerequisites above are a separate relation.
      card.ontoggle = () => {
        if (!card.open || !card.isConnected) return;
        card.ontoggle = null;
        const statement = el("div", "fd-markdown");
        card.append(statement);
        ctx.ui.mountMarkdown(statement, { text: node.statement }, { signal: render.signal });
        for (const { premises, conclusion } of graph.chains) {
          const incoming = conclusion === node.id;
          if (!incoming && !premises.includes(node.id)) continue;
          const row = el("div", "fd-graph-chain");
          row.append(note(incoming ? "由这些前提推出" : "参与推导"));
          for (const ref of [...premises, conclusion]) {
            const target = nodes.get(ref)!;
            if (ref === conclusion) row.append(" → ");
            else if (ref !== premises[0]) row.append(" ＋ ");
            const other = target.skillId;
            const label = other && other !== id ? button(target.name, () => choose(other, true), "plain")
              : el(ref === node.id ? "strong" : "span", "", target.name);
            label.title = target.statement;
            row.append(label);
          }
          card.append(row);
        }
      };
      if (expanded.has(node.id)) card.open = true;
    }
  }
  picker.onchange = () => choose(picker.value);
  const stop = ctx.onNotification(event => { if (event.topic === "study-updated") void load(); });
  const resync = ctx.onResync(load);
  void load();
  return () => { stop(); resync(); render.abort(); root.remove(); };
}
