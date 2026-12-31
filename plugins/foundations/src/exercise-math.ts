import type { Skill } from "./bank.ts";

// Only process math written by the exercise generators. Keep their plain text
// as the permanent question identity, answer key, and radio value.
const display = (tex: string) => "$$\n" + tex + "\n$$";
const block = (lead: string, tex: string) => lead + "\n\n" + display(tex);

function typesetProblem(text: string) {
  // Give limits and indices their mathematical position, using only the
  // quantities already present on the question side.
  const series = /^i 从 (\d+) 到 (\d+)，求(?:常数项之和)? ([ΣΠ]) (i|\d+)。$/.exec(text);
  if (series) return block("计算下式。", (series[3] === "Σ" ? "\\sum" : "\\prod") +
    "_{i=" + series[1] + "}^{" + series[2] + "} " + series[4]);
  const integral = /^求 2t \+ (\d+) 从 t = 0 到 t = (\d+) 的定积分。$/.exec(text);
  if (integral) return block("计算定积分。", "\\int_{0}^{" + integral[2] + "} (2t+" + integral[1] + ")\\,\\mathrm{d}t");
  const product = /^A 的第 1 行为 \[(\d+), 2\]，B 的第 2 列为 \[3, (\d+)\]ᵀ。求 AB 的第 1 行第 2 列。$/.exec(text);
  if (product) return block("已知矩阵 $A$ 的第 1 行和 $B$ 的第 2 列如下。求 $(AB)_{12}$。",
    "A_{1,:}=\\begin{bmatrix}" + product[1] + "&2\\end{bmatrix},\\qquad B_{:,2}=\\begin{bmatrix}3\\\\" + product[2] + "\\end{bmatrix}");
  const likelihood = /^对数似然为 (\d+) ln p \+ (\d+) ln\(1−p\)，0 < p < 1。令导数为 0，求 p。$/.exec(text);
  if (likelihood) return block("给定对数似然函数，令 $\\ell'(p)=0$，求 $p$。",
    "\\ell(p)=" + likelihood[1] + "\\ln p+" + likelihood[2] + "\\ln(1-p),\\quad 0<p<1");
  return undefined;
}

// Vocabulary is deliberately limited to bank.ts, not a general expression
// parser. Handle fractions before powers so grouped exponents stay intact.
function formula(source: string) {
  return source
    .replaceAll("−", "-")
    .replace(/(\d+)\^\(1\/2\)/g, "\\sqrt{$1}")
    .replace(/(ln\(\d+\)|e\^\d+|\d+)\s*\/\s*(?:\(([^()]+)\)|(ln\(\d+\)|e\^\d+|\d+|p))/g,
      (_, top: string, group: string, bottom: string) => "\\frac{" + top + "}{" + (group ?? bottom) + "}")
    .replace(/\^(?:\(([^()]+)\)|(\d+|[a-z]))/g,
      (_, group: string, power: string) => "^{" + (group ?? power) + "}")
    .replace(/log(?:_(\d+)|₂)/g, (_, base: string) => "\\log_{" + (base ?? "2") + "}")
    .replace(/ln/g, "\\ln ")
    .replaceAll("²", "^{2}").replaceAll("⁰", "^{0}").replaceAll("¹", "^{1}")
    .replaceAll("ᵢ", "_{i}").replaceAll("ᵀ", "^{\\mathsf{T}}").replaceAll("′", "'")
    .replaceAll("×", "\\times ").replaceAll("÷", "\\div ").replaceAll("·", "\\cdot ")
    .replaceAll("±", "\\pm ").replaceAll("%", "\\%").replaceAll("|", "\\mid ")
    .replaceAll("Π", "\\prod ").replaceAll("Σ", "\\sum ")
    .replace(/^\{(\d+, \d+)\}$/, "\\{$1\\}")
    .replace(/ +/g, " ").trim();
}

export function exerciseMath(skill: Skill, text: string, prompt = false): string {
  if (skill.track !== "math" || text.includes("$")) return text;
  if (prompt) {
    const problem = typesetProblem(text);
    if (problem) return problem;
  }
  // The generated Chinese prose delimits the mathematical runs. Units and
  // words aren't variables. Plain quantities in prose retain their spacing.
  const pieces = text.replace(/[a-zA-Z0-9+\-−=<>^_(){}[\],|%?×÷·±⁰¹²ᵢᵀ′ΣΠ/ ]+/gu, run => {
    const raw = run.trim();
    if (!raw || /[A-Za-z]{3,}/.test(raw.replaceAll("log", "")) || raw.includes("MB")) return run;
    if (/^\d+$/.test(raw) && text !== raw) return run;
    if (raw === "ln(") return run.replace("ln", () => "$\\ln$");
    if (!/[a-zA-Z0-9ΣΠ]/.test(raw)) return run;
    const tex = formula(raw);
    if (!tex) return run;
    const inline = tex.includes("\\frac") && text === raw ? "\\displaystyle " + tex : tex;
    const delimit = prompt && text === raw ? display(tex) : "$" + inline + "$";
    return run.replace(raw, () => delimit);
  });
  return pieces;
}

// Model prose is untrusted. Only convert plain sentences with simple arithmetic
// to our own math syntax. Other feedback, including code, remains literal text.
export function adviceMath(skill: Skill, text: string): string {
  if (skill.track !== "math" || !/\d\s*[/^=×÷]/.test(text) ||
    !/^[\p{Script=Han}0-9 ，。！？：“”‘’、；（）()=+−×÷^/.%\-]+$/u.test(text)) return text;
  return exerciseMath(skill, text.replace(/\^([−-]\d+)/g, "^($1)"));
}
