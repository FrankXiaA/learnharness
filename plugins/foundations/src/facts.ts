import { skills } from "./bank.ts";
import type { Pattern, Trend } from "./memory.ts";
import type { Entry } from "./plan.ts";

// One short recall prompt per concept. Never turn an exercise, an answer
// submission or a teacher's message into a card.
// Keep the exact old wording beside each formula to recognize existing cards
// without changing saved text, edited cards, or their review schedules.
type CardSide = string | { previous: string; text: string };
const tex = String.raw;
const prompts: Record<string, [CardSide, CardSide]> = {
  arithmetic: ["分母不同的两个分数相加，第一步是什么？", "先通分，把两个分数写成分母相同的等值分数，再把分子相加。"],
  algebra: ["方程两边同时除以同一个数，要先确认什么？", "除数不为零。如果除数含未知数，要单独检查它为零时的情况。"],
  powers: [{ previous: "当 a 不为零时，怎样把 a 的负整数次幂写成正整数次幂？", text: tex`当 $a$ 不为零时，怎样把 $a$ 的负整数次幂写成正整数次幂？` }, { previous: "对正整数 n，a⁻ⁿ = 1 / aⁿ。", text: tex`对正整数 $n$，$a^{-n}=\frac{1}{a^n}$。` }],
  logs: ["对数的换底公式是什么？", { previous: "log_b(x) = log_c(x) / log_c(b)。x、b、c 均为正，b 和 c 均不等于 1。", text: tex`$$
\log_b(x)=\frac{\log_c(x)}{\log_c(b)}
$$

$x$、$b$、$c$ 均为正，$b$ 和 $c$ 均不等于 $1$。` }],
  ln: ["自然对数的底数是什么？它与指数函数有什么关系？", { previous: "底数是 e。ln 与以 e 为底的指数函数互为反函数。", text: tex`底数是 $e$。$\ln x$ 与以 $e$ 为底的指数函数 $e^x$ 互为反函数。` }],
  functions: [{ previous: "求复合函数 (f ∘ g)(x) 时，先算哪个函数？", text: tex`求复合函数 $(f\circ g)(x)$ 时，先算哪个函数？` }, { previous: "先算 g(x)，再把结果作为 f 的输入，得到 f(g(x))。", text: tex`先算 $g(x)$，再把结果作为 $f$ 的输入，得到 $f(g(x))$。` }],
  notation: [{ previous: "求和下标从 m 到 n，含两端且步长为 1，共有多少项？", text: tex`求和下标从 $m$ 到 $n$，含两端且步长为 $1$，共有多少项？` }, { previous: "整数 m ≤ n 时，共有 n − m + 1 项。", text: tex`整数 $m\le n$ 时，共有 $n-m+1$ 项。` }],
  logic: [{ previous: "如何否定「对所有 x，P(x) 都成立」？", text: tex`如何否定「对所有 $x$，$P(x)$ 都成立」？` }, { previous: "存在至少一个 x，使得 P(x) 不成立。", text: tex`存在至少一个 $x$，使得 $P(x)$ 不成立。` }],
  calculus: [{ previous: "复合函数 f(g(x)) 的导数怎样写？", text: tex`复合函数 $f(g(x))$ 的导数怎样写？` }, { previous: "f′(g(x)) · g′(x)。外层导数在内层函数值处取值，再乘内层导数。", text: tex`$$
f'(g(x))\cdot g'(x)
$$

外层导数在内层函数值处取值，再乘内层导数。` }],
  integrals: [{ previous: "连续函数 f 的原函数为 F，从 a 到 b 的定积分是多少？", text: tex`连续函数 $f$ 的原函数为 $F$，从 $a$ 到 $b$ 的定积分是多少？` }, { previous: "F(b) − F(a)，即上限的函数值减下限的函数值。", text: tex`$$
\int_a^b f(x)\,\mathrm{d}x=F(b)-F(a)
$$

即上限的函数值减下限的函数值。` }],
  vectors: ["两个非零实向量正交时，内积是多少？", { previous: "等于 0。", text: tex`等于 $0$。` }],
  matrices: [{ previous: "形状为 m × n 的矩阵右乘 n × p 的矩阵，结果是什么形状？", text: tex`形状为 $m\times n$ 的矩阵右乘 $n\times p$ 的矩阵，结果是什么形状？` }, { previous: "m × p。内侧维度匹配，外侧维度给出结果的形状。", text: tex`$m\times p$。内侧维度匹配，外侧维度给出结果的形状。` }],
  gradients: ["对多元函数的一个变量求偏导时，怎样处理其余自变量？", "把其余自变量视为常量。"],
  probability: [{ previous: "条件概率 P(A | B) 的公式和前提是什么？", text: tex`条件概率 $P(A\mid B)$ 的公式和前提是什么？` }, { previous: "当 P(B) > 0 时，P(A | B) = P(A ∩ B) / P(B)。", text: tex`当 $P(B)>0$ 时，

$$
P(A\mid B)=\frac{P(A\cap B)}{P(B)}
$$` }],
  statistics: [{ previous: "随机变量 X 的方差如何用期望表示？", text: tex`随机变量 $X$ 的方差如何用期望表示？` }, { previous: "Var(X) = E[(X − E[X])²]。", text: tex`$$
\operatorname{Var}(X)=\mathbb{E}\!\left[(X-\mathbb{E}[X])^2\right]
$$` }],
  estimation: ["把似然看成函数时，什么固定，什么变化？", "固定观测数据，改变模型参数。"],
  optimization: [{ previous: "学习率为 η，损失函数为 L，梯度下降如何更新参数 w？", text: tex`学习率为 $\eta$，损失函数为 $L$，梯度下降如何更新参数 $w$？` }, { previous: "w 新 = w 旧 − η · ∇L(w 旧)。", text: tex`$$
w_{\mathrm{new}}=w_{\mathrm{old}}-\eta\,\nabla L(w_{\mathrm{old}})
$$` }],
  "c-basics": ["C 语言中，两个 int 做除法时如何处理小数部分？", "在除法有定义时，结果向零截断。例如 −7 / 2 得到 −3。"],
  pointers: ["在 C 中，&x 和 *p 分别表示什么？", "&x 取得 x 的地址。若 p 有效且指向 x，*p 就表示 x 本身。"],
  arrays: ["C 字符串结尾额外存放什么？strlen 会把它算进去吗？", "额外存放一个空字符 '\\0'，strlen 不计入这个终止符。"],
  memory: ["free(p) 后，其他仍指向该内存的指针可以继续解引用吗？", "不可以。该内存的生命周期已结束，所有指向它的别名都失效。"],
  linux: ["gcc 的 -g 和 -o 选项各有什么用途？", "-g 生成调试信息，-o 指定输出文件名。"],
  debugging: ["在 GDB 中，哪条命令执行当前行并通常跳过被调用函数内部？", "next，简写 n。"],
  python: ["Python 的 range(start, stop) 是否包含 stop？", "不包含。默认步长为 1，从 start 取到 stop 之前。"],
  numpy: ["对 NumPy 的两个二维数组，@ 和 * 有什么区别？", "@ 做矩阵乘法，* 做逐元素乘法并遵循广播规则。"],
};

export function factMath(skillId: string, field: "question" | "answer", raw: string) {
  const side = prompts[skillId]?.[field === "question" ? 0 : 1];
  return side && typeof side !== "string" && side.previous === raw ? side.text : raw;
}

// A transferable error has a single stable receipt across all courses. General
// diagnoses (calculation, setup, concept) reuse the skill's original card.
const checks: Partial<Record<Pattern, [name: string, question: string, answer: string]>> = {
  place: ["小数位值", tex`乘以 $10^{-n}$ 时，小数点往哪边移动几位？（$n$ 为正整数）`,
    tex`向左移 $n$ 位，位数不足时补零。可以乘回 $10^n$ 验算。`],
  sign: ["正负号", tex`怎样去掉 $a-(b-c)$ 中的括号？`,
    tex`括号前是减号，括号内每一项都要变号，得到 $a-b+c$。`],
  inverse: ["倒数", "怎样检查两个数是否互为倒数？",
    tex`两数的乘积应为 $1$。例如 $\frac{2}{3}\times\frac{3}{2}=1$。零没有倒数。`],
  boundary: ["端点与边界", tex`从整数 $a$ 起，每次加一，在 $b$ 之前停止。最后取哪个数？（$a<b$，$b$ 为整数）`,
    tex`最后取 $b-1$，共取 $b-a$ 个数。如果包含 $b$，就再多一个。`],
  condition: ["适用条件", "怎样用一个临界值检查某条规则的适用条件？",
    tex`先写出前提，再检查临界值是否满足。例如规则要求 $x>0$，代入 $x=0$ 就不能使用这条规则。`],
};

export function studyFacts(rows: Entry[], trends: Trend[] = [], recurring: string[] = []) {
  const streak = new Map<string, number>();
  for (const row of rows) {
    if (row.checkpoint) continue;
    const prior = streak.get(row.skillId) ?? 0;
    streak.set(row.skillId, row.correct && !row.hinted ? 0 : prior + 1);
  }
  const focused = new Set<string>();
  for (const skillId of recurring) streak.set(skillId, 2);
  const patterns = new Set<Pattern>();
  for (const { skillId, pattern, count } of trends) {
    if (count < 2 || !Object.hasOwn(prompts, skillId)) continue;
    if (Object.hasOwn(checks, pattern)) {
      focused.add(skillId);
      patterns.add(pattern);
    } else if (pattern === "calculation" || pattern === "concept" || pattern === "setup") {
      streak.set(skillId, count);
    }
  }
  const specific = [...patterns].map(pattern => {
    const [name, question, answer] = checks[pattern]!;
    return { skillId: "pattern-" + pattern, name, question, answer };
  });
  const general = skills.filter(s => !focused.has(s.id) && (streak.get(s.id) ?? 0) >= 2).map(s => {
    const [question, answer] = prompts[s.id]!;
    return {
      skillId: s.id, name: s.title,
      ...(typeof question === "string" ? { question } : { question: question.text, previousQuestion: question.previous }),
      answer: typeof answer === "string" ? answer : answer.text,
    };
  });
  return [...specific, ...general].slice(0, 32);
}
