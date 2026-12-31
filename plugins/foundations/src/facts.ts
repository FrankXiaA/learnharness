import { skills } from "./bank.ts";
import type { Entry } from "./plan.ts";

// One short recall prompt per concept. Never turn an exercise, an answer
// submission or a teacher's message into a card.
const prompts: Record<string, [string, string]> = {
  arithmetic: ["分母不同的两个分数相加，第一步是什么？", "先通分，把两个分数写成分母相同的等值分数，再把分子相加。"],
  algebra: ["方程两边同时除以同一个数，要先确认什么？", "除数不为零。如果除数含未知数，要单独检查它为零时的情况。"],
  powers: ["当 a 不为零时，怎样把 a 的负整数次幂写成正整数次幂？", "对正整数 n，a⁻ⁿ = 1 / aⁿ。"],
  logs: ["对数的换底公式是什么？", "log_b(x) = log_c(x) / log_c(b)。x、b、c 均为正，b 和 c 均不等于 1。"],
  ln: ["自然对数的底数是什么？它与指数函数有什么关系？", "底数是 e。ln 与以 e 为底的指数函数互为反函数。"],
  functions: ["求复合函数 (f ∘ g)(x) 时，先算哪个函数？", "先算 g(x)，再把结果作为 f 的输入，得到 f(g(x))。"],
  notation: ["求和下标从 m 到 n，含两端且步长为 1，共有多少项？", "整数 m ≤ n 时，共有 n − m + 1 项。"],
  logic: ["如何否定「对所有 x，P(x) 都成立」？", "存在至少一个 x，使得 P(x) 不成立。"],
  calculus: ["复合函数 f(g(x)) 的导数怎样写？", "f′(g(x)) · g′(x)。外层导数在内层函数值处取值，再乘内层导数。"],
  integrals: ["连续函数 f 的原函数为 F，从 a 到 b 的定积分是多少？", "F(b) − F(a)，即上限的函数值减下限的函数值。"],
  vectors: ["两个非零实向量正交时，内积是多少？", "等于 0。"],
  matrices: ["形状为 m × n 的矩阵右乘 n × p 的矩阵，结果是什么形状？", "m × p。内侧维度匹配，外侧维度给出结果的形状。"],
  gradients: ["对多元函数的一个变量求偏导时，怎样处理其余自变量？", "把其余自变量视为常量。"],
  probability: ["条件概率 P(A | B) 的公式和前提是什么？", "当 P(B) > 0 时，P(A | B) = P(A ∩ B) / P(B)。"],
  statistics: ["随机变量 X 的方差如何用期望表示？", "Var(X) = E[(X − E[X])²]。"],
  estimation: ["把似然看成函数时，什么固定，什么变化？", "固定观测数据，改变模型参数。"],
  optimization: ["学习率为 η，损失函数为 L，梯度下降如何更新参数 w？", "w 新 = w 旧 − η · ∇L(w 旧)。"],
  "c-basics": ["C 语言中，两个 int 做除法时如何处理小数部分？", "在除法有定义时，结果向零截断。例如 −7 / 2 得到 −3。"],
  pointers: ["在 C 中，&x 和 *p 分别表示什么？", "&x 取得 x 的地址。若 p 有效且指向 x，*p 就表示 x 本身。"],
  arrays: ["C 字符串结尾额外存放什么？strlen 会把它算进去吗？", "额外存放一个空字符 '\\0'，strlen 不计入这个终止符。"],
  memory: ["free(p) 后，其他仍指向该内存的指针可以继续解引用吗？", "不可以。该内存的生命周期已结束，所有指向它的别名都失效。"],
  linux: ["gcc 的 -g 和 -o 选项各有什么用途？", "-g 生成调试信息，-o 指定输出文件名。"],
  debugging: ["在 GDB 中，哪条命令执行当前行并通常跳过被调用函数内部？", "next，简写 n。"],
  python: ["Python 的 range(start, stop) 是否包含 stop？", "不包含。默认步长为 1，从 start 取到 stop 之前。"],
  numpy: ["对 NumPy 的两个二维数组，@ 和 * 有什么区别？", "@ 做矩阵乘法，* 做逐元素乘法并遵循广播规则。"],
};

export function studyFacts(rows: Entry[]) {
  const streak = new Map<string, number>();
  for (const row of rows) {
    const prior = streak.get(row.skillId) ?? 0;
    streak.set(row.skillId, row.correct && !row.hinted ? 0 : prior + 1);
  }
  return skills.filter(s => (streak.get(s.id) ?? 0) >= 2).map(s => {
    const [question, answer] = prompts[s.id]!;
    return { skillId: s.id, name: s.title, question, answer };
  });
}
