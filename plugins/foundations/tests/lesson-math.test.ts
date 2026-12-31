import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToString } from "katex";
import { fromMarkdown } from "mdast-util-from-markdown";
import { mathFromMarkdown } from "mdast-util-math";
import { math } from "micromark-extension-math";
import { skills } from "../src/bank.ts";
import { factMath, studyFacts } from "../src/facts.ts";
import type { Entry } from "../src/plan.ts";

// Parse Markdown before rendering: valid TeX inside the wrong delimiters
// would otherwise pass while leaving a formula visible as source text.
function checkMath(text: string, label: string) {
  const tree = fromMarkdown(text, { extensions: [math()], mdastExtensions: [mathFromMarkdown()] });
  let count = 0;
  let displays = 0;
  for (const block of tree.children) {
    for (const node of block.type === "paragraph" ? block.children : [block]) {
      if (node.type === "text") {
        assert.doesNotMatch(node.value, /[$\\^_⁻²³ΣΠη∇]/, label);
        continue;
      }
      assert.ok(node.type === "math" || node.type === "inlineMath", label);
      const displayMode = node.type === "math";
      const html = renderToString(node.value, { displayMode, throwOnError: true, strict: "error", trust: false });
      assert.match(html, /class="katex"/, label);
      assert.doesNotMatch(html, /katex-error/, label);
      if (displayMode) displays++;
      count++;
    }
  }
  assert.equal(text.split("\n").filter(line => line === "$$").length, displays * 2, label);
  assert.ok(count > 0, label);
}

test("all 17 worked examples and all formula-bearing lessons render, leaving other prose and code unchanged", () => {
  const formatted = new Set(["powers", "logs", "ln", "notation", "calculus", "probability", "estimation"]);
  assert.equal(skills.filter(s => s.track === "math").length, 17);
  for (const skill of skills) {
    for (const field of ["lesson", "example"] as const) {
      const text = skill[field];
      if (skill.track === "math" && (field === "example" || formatted.has(skill.id))) {
        checkMath(text, skill.id + "." + field);
      } else {
        assert.ok(!text.includes("$"));
      }
    }
  }
});

test("the authored cards render both sides independently, without changing custom or already formatted content", () => {
  const misses = skills.map(({ id }, i): Entry => ({
    id: "miss-" + i, skillId: id, at: i, version: 1, correct: false, hinted: false,
    mode: "practice", kind: "standard", seed: 1, elapsedMs: 1000,
    prompt: "", input: "", answer: "", explanation: "",
  }));
  const cards = studyFacts([...misses, ...misses.map(m => ({ ...m, id: m.id + "-2" }))]);
  const questions = new Set(["powers", "functions", "notation", "logic", "calculus", "integrals",
    "matrices", "probability", "statistics", "optimization"]);
  const answers = new Set([...questions, "logs", "ln", "vectors"]);
  assert.equal(cards.length, skills.length);
  for (const card of cards) {
    for (const field of ["question", "answer"] as const) {
      const raw = card[field];
      const text = factMath(card.skillId, field, raw);
      if ((field === "question" ? questions : answers).has(card.skillId)) {
        checkMath(text, card.skillId + "." + field);
      } else {
        assert.equal(text, raw);
        assert.ok(!text.includes("$"));
      }
      assert.equal(factMath(card.skillId, field, text), text);
      assert.equal(factMath(card.skillId, field, "笔记 " + raw), "笔记 " + raw);
    }
  }
});

test("display math retains bounds, order, conditioning and direction of update", () => {
  const example = (id: string) => skills.find(s => s.id === id)!.example;
  assert.ok(example("notation").includes("\\sum_{i=0}^{3}(i+1)"));
  assert.ok(example("notation").includes("\\prod_{i=0}^{3}(i+1)"));
  assert.ok(example("integrals").includes("\\int_1^3 2t\\,\\mathrm{d}t"));
  assert.ok(example("functions").includes("g(f(3)) &= g(7)=49"));
  assert.ok(example("matrices").includes("C_{21}=A_{21}B_{11}+A_{22}B_{21}"));
  assert.ok(example("optimization").includes("1-\\frac{1}{4}\\cdot(-4)=2"));
  const probability = factMath("probability", "answer", "当 P(B) > 0 时，P(A | B) = P(A ∩ B) / P(B)。");
  assert.ok(probability.includes("P(A\\mid B)=\\frac{P(A\\cap B)}{P(B)}"));
});
