import type { GraphSnapshot, PluginBackendContext } from "learnharness-plugin-api";
import type { Memory } from "./memory.ts";
import { identify } from "./native.ts";

type Proposition = { id: string; name: string; statement: string; skillId?: string };
type Argument = { premises: string[]; conclusion: string };

export type StudyGraph = {
  memory: Memory;
  available: boolean;
  total: number;
  nodes: Proposition[];
  chains: Argument[];
};

// This view is a read-time join. Neither learner observations nor skill
// prerequisites are propositions or logical implications in the native graph.
export function graphEvidence(learning: Pick<PluginBackendContext["learning"], "graph">, memory: Memory): StudyGraph {
  let graph: GraphSnapshot;
  try {
    graph = learning.graph();
  } catch {
    return { memory, available: false, total: 0, nodes: [], chains: [] };
  }
  const nodes = new Map<string, Proposition>();
  const matched = new Set<string>();
  for (const { id, name, statement } of graph.propositions) {
    const skillId = identify(name + "\n" + statement);
    if (skillId) matched.add(id);
    nodes.set(id, { id, name, statement, ...(skillId ? { skillId } : {}) });
  }

  // Retain only the immediate neighbourhood. Keep joint premises together,
  // including an unclassified premise, and never send source paths or aliases.
  const visible = new Set(matched);
  const chains: Argument[] = [];
  for (const { premises, conclusion } of graph.chains) {
    if (!matched.has(conclusion) && !premises.some(id => matched.has(id))) continue;
    if (!nodes.has(conclusion) || !premises.length || !premises.every(id => nodes.has(id))) continue;
    chains.push({ premises, conclusion });
    visible.add(conclusion);
    for (const id of premises) visible.add(id);
  }
  return { memory, available: true, total: nodes.size, nodes: [...visible].map(id => nodes.get(id)!), chains };
}
