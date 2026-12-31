import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToString } from "katex";
import { fromMarkdown } from "mdast-util-from-markdown";
import { mathFromMarkdown } from "mdast-util-math";
import { math } from "micromark-extension-math";
import { grade, question, skills } from "../src/bank.ts";
import { adviceMath, exerciseMath } from "../src/exercise-math.ts";
import { skillById } from "../src/plan.ts";

const prompt = (id: string, seed = 1) =>
  exerciseMath(skillById.get(id)!, question(id, seed, "standard").prompt, true);

test("assistant prose can typeset simple arithmetic but never activates untrusted markup", () => {
  const skill = skillById.get("powers")!;
  assert.ok(adviceMath(skill, "检查10^-4是否等于1/(10^4)。").includes("\\frac{1}{10^{4}}"));
  assert.ok(adviceMath(skill, "先算10^-4。").includes("10^{-4}"));
  for (const text of ["1/2 [点这里](file:notes)", "1/2 \\href{bad}{链接}", "1/2 $x$", "1/2 <img>"]) {
    assert.equal(adviceMath(skill, text), text);
  }
  assert.equal(adviceMath(skillById.get("c-basics")!, "1/2"), "1/2");
});

test("multi-digit bounds, grouped powers, stacked fractions and matrix orientation survive formatting", () => {
  assert.match(prompt("arithmetic"), /\\frac\{1\}\{2\} \+ \\frac\{1\}\{4\}/);
  assert.ok(prompt("logs", 30).includes("\\log_{10}(\\frac{1}{100000})"));
  assert.ok(prompt("ln", 3).includes("\\frac{e^{2}}{e^{4}}"));
  assert.ok(prompt("powers", 2).includes("2^{-2}"));
  assert.ok(prompt("powers", 3).includes("\\sqrt{4}"));
  assert.ok(prompt("notation").includes("\\sum_{i=1}^{2} i"));
  assert.ok(prompt("notation", 2).includes("\\prod_{i=2}^{4} i"));
  assert.ok(prompt("notation", 3).includes("\\sum_{i=0}^{2} 2"));
  assert.ok(prompt("integrals", 6).includes("\\int_{0}^{7} (2t+3)"));
  assert.ok(prompt("matrices").includes("\\begin{bmatrix}3\\\\2\\end{bmatrix}"));
  assert.ok(prompt("estimation").includes("\\ell(p)=2\\ln p+2\\ln(1-p)"));
});

test("exercise Markdown parses and renders in strict KaTeX across generators without changing grades or code", () => {
  const seen = new Set<string>();
  for (const s of skills) {
    for (const kind of ["standard", "transfer", "explain"] as const) {
      for (let seed = 1; seed <= 32; seed++) {
        const q = question(s.id, seed, kind);
        for (const raw of [q.prompt, q.explanation, q.hint, q.answer, ...(q.choices ?? [])]) {
          const text = exerciseMath(s, raw, raw === q.prompt);
          if (s.track !== "math") {
            assert.equal(text, raw);
            continue;
          }
          if (seen.has(text)) continue;
          seen.add(text);
          const tree = fromMarkdown(text, { extensions: [math()], mdastExtensions: [mathFromMarkdown()] });
          for (const block of tree.children) {
            for (const part of block.type === "paragraph" ? block.children : [block]) {
              if (part.type === "text") {
                assert.doesNotMatch(part.value, /[$\\^_⁰¹²ᵀᵢΣΠ×÷=]|\d\/\d/, raw);
                continue;
              }
              assert.ok(part.type === "inlineMath" || part.type === "math", raw);
              const html = renderToString(part.value, { displayMode: part.type === "math", strict: "error", trust: false, throwOnError: true });
              assert.match(html, /class="katex"/, raw);
            }
          }
        }
        assert.deepEqual(q, question(s.id, seed, kind));
        assert.ok(grade(q, q.answer));
      }
    }
  }
});
