import assert from "node:assert/strict";
import { test } from "node:test";
import type { GraphChain, GraphNode, GraphSnapshot, PluginFrontendContext } from "learnharness-plugin-api";
import { graphEvidence } from "../src/graph.ts";
import { registerStudyGraph } from "../src/graph-ui.ts";
import type { Memory } from "../src/memory.ts";

const memory: Memory = {
  skills: [{ skillId: "powers", total: 5, independentCorrect: 2, misses: 3, hinted: 1,
    lastAt: 1000, dueAt: 2000, habits: [{ strategy: "derive", count: 2, lastAt: 990 }],
    trends: [{ skillId: "powers", pattern: "place", count: 3, lastAt: 990 }] }],
  habits: [], trends: [],
};
const provenance = [{ chatId: "private-chat", messageId: "private-message" }];
const prop = (id: string, name: string, statement: string): GraphNode => ({
  id, name, statement, aliases: ["private-alias 负指数"], createdAt: "2027-01-01", provenance,
});
const chain = (id: string, premises: string[], conclusion: string): GraphChain =>
  ({ id, premises, conclusion, createdAt: "2027-01-01", provenance });
const makeGraph = (propositions: GraphNode[], chains: GraphChain[] = []): GraphSnapshot => ({
  propositions, nodes: [...propositions, prop("arg_1", "负指数", "private-junction")],
  chains, edges: [], logicalEdges: [], impLinks: [], clusters: [],
  sessions: { s: "private-session" }, fileSources: { f: "private-path" }, nodeSessions: {},
});

test("a live native proposition joins once and retains joint premises without exporting provenance", () => {
  const p = prop("n_1", "负指数", "非零数的负整数次幂可写成正整数次幂的倒数。");
  const graph = makeGraph([
    p, prop("n_2", "非零条件", "底数不为零。"), prop("n_3", "等式", "等式两边相等。"),
    prop("n_4", "化简", "此题需要通分。"), prop("n_5", "无关", "private-unrelated"),
  ], [
    chain("arg_1", ["n_2", "n_3"], "n_1"), chain("arg_2", ["n_1"], "n_4"),
    chain("arg_3", ["n_5"], "n_3"), chain("arg_4", ["removed"], "n_1"),
  ]);
  const before = structuredClone({ graph, memory });
  const read = () => graphEvidence({ graph: () => graph }, memory);
  const view = read();
  assert.deepEqual(view, read());
  assert.equal(view.total, 5);
  assert.deepEqual(view.nodes.map(n => [n.id, n.skillId]), [
    ["n_1", "powers"], ["n_4", "arithmetic"], ["n_2", undefined], ["n_3", undefined],
  ]);
  assert.deepEqual(view.chains, [
    { premises: ["n_2", "n_3"], conclusion: "n_1" }, { premises: ["n_1"], conclusion: "n_4" },
  ]);
  assert.doesNotMatch(JSON.stringify(view), /private-/);
  assert.deepEqual({ graph, memory }, before);

  graph.propositions = graph.propositions.filter(node => node.id !== p.id);
  assert.deepEqual(read().nodes.map(n => n.id), ["n_4"]);
  assert.deepEqual(read().chains, []);
  assert.deepEqual(read().memory, memory);
});

test("empty, unavailable and ambiguous native graphs leave local skill evidence intact", () => {
  const empty = graphEvidence({ graph: () => makeGraph([]) }, memory);
  assert.deepEqual(empty, { available: true, total: 0, nodes: [], chains: [], memory });
  assert.deepEqual(graphEvidence({ graph() { throw Error("private-error"); } }, memory), { ...empty, available: false });
  const mixed = graphEvidence({ graph: () => makeGraph([
    prop("n_1", "负指数", "需要先解方程。"), prop("n_2", "log", "debug log levels"),
  ]) }, memory);
  assert.deepEqual(mixed, { ...empty, total: 2 });
});

test("the graph toolbar and the skill route open one registered panel", () => {
  let opens = 0;
  let action!: () => void;
  const ctx = {
    registerSidePanel({ id }: { id: string }) {
      assert.equal(id, "study-graph");
      return { open() { opens++; } };
    },
    registerAction({ run }: { run: () => void }) { action = run; },
    placeAction(placement: unknown) {
      assert.deepEqual(placement, { id: "study-graph", actionId: "study-graph", location: "graph" });
    },
  };
  const open = registerStudyGraph(ctx as unknown as PluginFrontendContext);
  assert.equal(opens, 0);
  action();
  open();
  assert.equal(opens, 2);
});
