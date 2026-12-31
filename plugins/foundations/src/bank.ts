// The curriculum and grading run entirely on the learner's machine. Keep the
// generators pure so a stored (skillId, seed, kind) reproduces the same item.
export type Track = "math" | "systems" | "python";
export type Skill = {
	id: string;
	title: string;
	track: Track;
	courses: string[];
	prereqs: string[];
	lesson: string;
	example: string;
	foundation: boolean;
};
export type Kind = "standard" | "explain" | "transfer";
export type Question = {
	prompt: string;
	hint: string;
	answer: string;
	explanation: string;
	choices?: string[];
	error: string;
};

const tex = String.raw;
const shared = ["18-665", "18-661"];
const makeUnit = (track: Track, courses: string[], foundation = false) =>
	(id: string, title: string, prereqs: string[], lesson: string, example: string): Skill =>
		({ id, title, track, courses, prereqs, lesson, example, foundation });
const base = makeUnit("math", shared, true);
const math = makeUnit("math", shared);
const systems = makeUnit("systems", ["18-613"]);
const python = makeUnit("python", ["18-661"]);

// Prerequisites reference a shared skill once, even when multiple courses use it.
export const skills: Skill[] = [
	base("arithmetic", "分数与比例", [],
		"分母表示一份有多大，分子表示有多少份。加减前先统一每份的大小。百分数就是分母为 100 的分数。",
		tex`先走了全程的 $\frac{1}{2}$，又走了全程的 $\frac{1}{4}$。通分后相加。

$$
\frac{2}{4}+\frac{1}{4}=\frac{3}{4}=75\%
$$`),
	base("algebra", "方程与代数化简", ["arithmetic"],
		"把等号想成平衡的天平。两边做相同的加减，或同乘、同除一个非零数，平衡仍然成立。去括号时要把系数分配给每一项。",
		tex`解方程 $3(x-2)=12$。两边先除以 $3$，再加 $2$。

$$
\begin{aligned}
x-2 &= \frac{12}{3}=4 \\
x &= 4+2=6
\end{aligned}
$$

代回左边得到 $3(6-2)=12$。`),
	base("powers", "指数与根式", ["arithmetic"],
		tex`正整数次幂表示连乘。指数每减 $1$ 就除以一次底数。所以非零数的零次幂是 $1$，负指数代表取倒数。正数的 $\frac{1}{2}$ 次幂是它的正平方根。`,
		tex`底数为 $2$ 时，指数每减 $1$，结果就除以 $2$。

$$
\begin{aligned}
2^3 &= 8 \\
2^2 &= 8 \div 2 = 4 \\
2^1 &= 4 \div 2 = 2 \\
2^0 &= 2 \div 2 = 1 \\
2^{-1} &= 1 \div 2 = \frac{1}{2}
\end{aligned}
$$

另有 $9^{1/2}=\sqrt{9}=3$。`),
	base("logs", "对数 log 与换底", ["powers"],
		tex`$\log_b(x)$ 问的是“$b$ 的多少次方等于 $x$”。在实数范围内，$b>0$ 且 $b\ne 1$，$x>0$。同底幂相乘时指数相加，所以对数把乘积变成和。换底时可用自然对数。

$$
\log_b(x)=\frac{\ln x}{\ln b}
$$`,
		tex`$2^{-3}=\frac{1}{8}$，所以 $\log_2\!\left(\frac{1}{8}\right)=-3$。

$$
\begin{aligned}
\log_2(4\cdot 8) &= \log_2 4 + \log_2 8 \\
&= 2+3=5
\end{aligned}
$$

不能把这个规则套到 $4+8$ 上。`),
	base("ln", "自然对数 ln", ["logs"],
		tex`$\ln$ 就是以 $e\approx 2.71828$ 为底的对数。$e$ 是单位时间按 $100\%$ 连续复利增长的倍数。$\ln(x)$ 表示从 $1$ 按这种方式增长到 $x$ 需要多久。若 $0<x<1$，这个时间为负。`,
		tex`$\ln(e^{-2})=-2$，$e^{\ln 5}=5$。当 $0<p<1$ 时，可以把乘积的对数展开。

$$
\begin{aligned}
&\ln\!\bigl[p^2(1-p)^3\bigr] \\
&\quad=2\ln p+3\ln(1-p)
\end{aligned}
$$`),
	base("functions", "函数、复合与反函数", ["algebra"],
		"函数把一个允许的输入映射到唯一的输出。复合函数从内到外计算，反函数则从输出倒推输入。先检查分母、根号和对数的限制。",
		tex`设 $f(x)=2x+1$，$g(x)=x^2$。从内到外计算。

$$
\begin{aligned}
f(g(3)) &= f(9)=19 \\
g(f(3)) &= g(7)=49
\end{aligned}
$$`),
	base("notation", "求和、连乘与下标", ["arithmetic"],
		tex`$\sum$ 表示把每一项相加，$\prod$ 表示把每一项相乘。先找下标从哪里开始、在哪里结束，再展开前两项和最后一项。`,
		tex`当 $i$ 从 $0$ 取到 $3$ 时，求和与连乘各有四项。

$$
\begin{aligned}
\sum_{i=0}^{3}(i+1) &= 1+2+3+4 \\
&=10 \\
\prod_{i=0}^{3}(i+1) &= 1\cdot 2\cdot 3\cdot 4 \\
&=24
\end{aligned}
$$`),
	math("logic", "集合与逻辑", ["notation"],
		"“对所有”要求每个元素都满足条件，一个反例即可推翻。“存在”只需找出一个例子。集合的交集要求同时满足两个条件。",
		tex`命题“每个实数的平方都大于 $0$”可用 $x=0$ 推翻，因为 $0^2=0$。`),
	math("calculus", "导数与链式法则", ["functions", "ln"],
		tex`导数是局部变化率。复合函数每一层都会缩放变化率，沿着由外到内的路径相乘。$\ln(x)$ 的导数为 $\frac{1}{x}$。`,
		tex`设 $y=\ln(3x+1)$。内层函数 $3x+1$ 的导数是 $3$。

$$
y'=\frac{1}{3x+1}\cdot 3=\frac{3}{3x+1}
$$`),
	math("integrals", "积分与累积", ["calculus"],
		"把每小段的高度乘宽度再相加，可近似有向面积。分段越来越细就得到定积分。用原函数在上限和下限的值相减可算出累积量。",
		tex`速度为 $2t$ 米/秒。从 $t=1$ 到 $t=3$，对速度积分求位移。

$$
\begin{aligned}
\int_1^3 2t\,\mathrm{d}t &= \bigl[t^2\bigr]_1^3 \\
&=3^2-1^2=8
\end{aligned}
$$

这段时间内的位移为 $8$ 米。`),
	math("vectors", "向量与内积", ["algebra", "notation"],
		"两个等长向量的内积是对应元素相乘再求和。它得到一个数，可表示一个向量沿另一个方向的分量乘以后者的长度。",
		tex`把对应分量相乘，再求和。

$$
\begin{aligned}
&(2,1)\cdot(1,-2) \\
&\quad=2\cdot 1+1\cdot(-2) \\
&\quad=2-2=0
\end{aligned}
$$

这两个非零向量的内积为 $0$，所以它们正交。`),
	math("matrices", "矩阵乘法与转置", ["vectors"],
		"左矩阵的每一行和右矩阵的每一列做内积。中间两个维度必须相等，外侧两个维度就是结果的形状。转置会交换行列。",
		tex`$3\times 2$ 的矩阵 $A$ 乘 $2\times 4$ 的矩阵 $B$，得到 $3\times 4$ 的矩阵 $C$。结果的第 $2$ 行第 $1$ 列来自左边第 $2$ 行和右边第 $1$ 列。

$$
C_{21}=A_{21}B_{11}+A_{22}B_{21}
$$`),
	math("gradients", "偏导数与梯度", ["calculus", "vectors"],
		"对一个变量求偏导时固定其他变量。按坐标顺序把所有偏导排成向量，就是梯度。它指向函数值上升最快的方向（梯度非零时）。",
		tex`设 $f(x,y)=x^2+xy$。分别求两个偏导数，再代入点 $(1,2)$。

$$
\begin{aligned}
\nabla f(x,y)&=(2x+y,\,x) \\
\nabla f(1,2)&=(4,\,1)
\end{aligned}
$$`),
	math("probability", "条件概率与独立性", ["arithmetic", "notation"],
		tex`条件概率 $P(A\mid B)$ 把样本空间缩小到 $B$。当 $P(B)>0$ 时，

$$
P(A\mid B)=\frac{P(A\cap B)}{P(B)}
$$

若结果等于 $P(A)$，这两个事件独立。`,
		tex`掷一枚公平骰子，已知点数为偶数，可能的结果是 $\{2,4,6\}$。其中大于 $3$ 的有两种，所以条件概率为 $\frac{2}{3}$。`),
	math("statistics", "期望、方差与密度", ["probability", "integrals"],
		"期望是按概率加权的平均值，方差是偏离期望的平方的期望。连续随机变量落在区间内的概率对应密度曲线下的面积。",
		tex`随机变量 $X$ 等概率取 $2$ 或 $6$。先求期望，再求方差。

$$
\begin{aligned}
\mathbb{E}[X]&=\frac{2+6}{2}=4 \\
\operatorname{Var}(X)&=\frac{(-2)^2+2^2}{2} \\
&=\frac{4+4}{2}=4
\end{aligned}
$$`),
	math("estimation", "似然与参数估计", ["probability", "ln", "calculus"],
		tex`固定观察到的数据，把它出现的概率看作参数的函数，就得到离散数据的似然。对正似然取 $\ln$ 会保留大小关系，同时把独立样本的连乘变成求和。`,
		tex`独立抛硬币的指定序列中有 $4$ 次正面和 $6$ 次反面。设正面概率为 $p$，其中 $0<p<1$。对数似然为

$$
\ell(p)=4\ln p+6\ln(1-p)
$$

最大似然估计为 $\hat{p}=\frac{4}{10}$。`),
	math("optimization", "梯度下降与平方损失", ["gradients", "matrices"],
		"模型预测与观测值之差叫残差。将残差平方作为损失后，用当前参数减去学习率乘梯度，得到下一次尝试的参数。步子太大可能越过最低点。",
		tex`损失函数 $L(w)=(w-3)^2$ 在 $w=1$ 处的导数为 $-4$。取学习率 $\eta=\frac{1}{4}$，更新后得到

$$
w_{\mathrm{new}}=1-\frac{1}{4}\cdot(-4)=2
$$`),
	systems("c-basics", "C 变量与控制流", [],
		"逐行追踪变量。赋值先算右边，再写回左边。正整数相除时，如果两边都是 int，小数部分会被截去。",
		"int x = 7 / 2; x += 1; 执行后 x 为 4。"),
	systems("pointers", "指针与间接访问", ["c-basics"],
		"&x 取得 x 的地址。若 p 保存着这个地址，*p 就访问 x。每一层解引用沿地址关系走一步。",
		"int x = 2; int *p = &x; int **q = &p; **q = 7; 沿 q → p → x，最终 x 为 7。"),
	systems("arrays", "数组与 C 字符串", ["pointers"],
		"长度为 n 的数组下标从 0 到 n−1。指针加 1 移动一个元素。C 字符串需要多一个字节存放末尾的空字符。",
		'char s[] = "abc"; 数组占 4 字节，strlen(s) 为 3，*(s+1) 为字符 b。'),
	systems("memory", "动态内存与所有权", ["arrays"],
		"分配内存要计算总字节数并检查分配结果。约定谁负责释放。释放成功后，所有指向这块空间的别名都不能再用来读写该空间。",
		"假设一个元素占 4 字节，容纳 3 个元素要 12 字节。常用的写法是 malloc(3 * sizeof *p)。"),
	systems("linux", "Linux 与编译", [],
		"先确认当前工作目录，再定位源文件。编译器把源文件编译为目标文件，再链接成可执行程序。用 -g 保留调试信息，用 -o 指定输出文件。",
		"在源文件目录执行 gcc -g sum.c -o sum，成功后可用 ./sum 启动程序。"),
	systems("debugging", "GDB 断点与调试", ["linux", "pointers"],
		"先用带调试信息的程序复现问题。断点让程序在目标行执行前停下。检查当前变量，单步运行，再比较预期值与实际值。",
		"在 GDB 中依次使用 break main、run、next 和 print x，观察赋值前后的 x。"),
	python("python", "Python 序列与循环", [],
		"range(start, stop) 包含起点、排除终点。列表切片也遵循左闭右开规则。列表的第一个元素下标为 0。",
		"list(range(2, 5)) 得到 [2, 3, 4]，对它求和得到 9。"),
	python("numpy", "NumPy 与线性预测", ["python", "matrices"],
		"把每个样本放在 X 的一行，每个特征放一列。X @ w 对每行做一次内积，得到每个样本的预测值。* 表示逐元素相乘。",
		"X 有 5 行、3 列，w 的形状是 (3,)。X @ w 的形状就是 (5,)。"),
];

function numeric(prompt: string, answer: number | string, hint: string, explanation: string, error: string): Question {
	return { prompt, answer: String(answer), hint, explanation, error };
}

// Rotate the answer position independently of the exercise template.
function choose(seed: number, prompt: string, answer: string, distractors: string[], hint: string, explanation: string, error: string): Question {
	const choices = distractors.slice();
	const hash = Math.imul(seed ^ (seed >>> 16), 0x9e3779b1) >>> 0;
	choices.splice(hash % (choices.length + 1), 0, answer);
	return { ...numeric(prompt, answer, hint, explanation, error), choices };
}

function fraction(a: number, b: number): string {
	let u = Math.abs(a), v = b;
	while (v) [u, v] = [v, u % v];
	return b === u ? String(a / u) : `${a / u}/${b / u}`;
}

// The exponent is a bounded integer token, never a learner-supplied expression.
// Move the decimal point with powers of ten so long mantissas remain exact.
function decimalRatio(mantissa: string, exponent = "0", percent = false): [bigint, bigint] | null {
	const exp = BigInt(exponent);
	if (exp < -128n || exp > 128n) return null;
	const places = mantissa.split(".")[1]?.length ?? 0;
	const shift = exp - BigInt(places) - (percent ? 2n : 0n);
	const digits = BigInt(mantissa.replace(".", ""));
	return shift < 0n ? [digits, 10n ** -shift] : [digits * 10n ** shift, 1n];
}

function ratio(raw: string): [bigint, bigint] | null {
	if (raw.length > 128) return null;
	// Limit compatibility conversion to normal typing forms. In particular
	// NFKC alone would silently turn 2² into 22 or the mixed number 1½ into 11/2.
	if (!/^[+＋−－-]?(?:[¼½¾⅐-⅞]|[0-9０-９.．/／⁄+＋−－eEｅＥ^＾()（）%％\s-]+)$/u.test(raw.trim())) return null;
	const value = raw.normalize("NFKC").replaceAll("−", "-").replaceAll("⁄", "/").trim();
	const pair = /^([+-]?\d+)\s*\/\s*([+-]?\d+)$/.exec(value);
	if (pair) return BigInt(pair[2]!) === 0n ? null : [BigInt(pair[1]!), BigInt(pair[2]!)];
	const power = /^([+-]?)10\s*\^\s*(?:([+-]?\d{1,3})|\(\s*([+-]?\d{1,3})\s*\))$/.exec(value);
	if (power) return decimalRatio(power[1] + "1", power[2] ?? power[3]);
	// Only a decimal literal can carry a percent sign. "1/2%" and "10^-2%"
	// leave it ambiguous whether the divisor or the exponent is a percentage.
	const decimal = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(?:[eE]([+-]?\d{1,3}))?(\s*%)?$/.exec(value);
	return decimal ? decimalRatio(decimal[1]!, decimal[2], !!decimal[3]) : null;
}

/** Describe exact numerical relationships, without guessing how the learner
 * got there. A reciprocal takes precedence when it is also a 100× difference. */
export function numericComparison(expected: string, input: string) {
	const target = ratio(expected), actual = ratio(input);
	if (!target || !actual) return "invalid";
	const want = target[0] * actual[1], got = actual[0] * target[1];
	if (got === want) return "equal";
	if (got === -want) return "sign";
	if (actual[0] * target[0] === actual[1] * target[1]) return "reciprocal";
	if (got === want * 10n) return "too-large-10";
	if (got * 10n === want) return "too-small-10";
	if (got === want * 100n) return "too-large-100";
	if (got * 100n === want) return "too-small-100";
	return "other";
}

export function grade(q: Question, input: string): boolean {
	if (q.choices) return input.trim() === q.answer;
	return numericComparison(q.answer, input) === "equal";
}

function foundation(id: string, n: number, kind: Kind): Question {
	// Rotate between four families per skill before increasing the operands.
	const index = Math.floor(n / 4);
	const mode = n % 4;
	const a = 2 + (index * 7) % 13, b = 2 + (index * 3) % 11;
	const x = 2 + (n * 7) % 17, y = 2 + (n * 3) % 13;
	const pick = choose.bind(null, n);
	switch (id) {
		case "arithmetic": {
			if (kind === "explain") return pick(`把 1/${x} 的每一份再平均分成 ${y} 小份，怎样写出原来 1/${x} 所占的比例？`,
				`${y}/${x * y}`, [`1/${x * y}`, `${y}/${x}`], "新的总份数和拿到的份数都变了。",
				"分子和分母同乘一个非零数，所占比例不变。", "等值分数");
			if (kind === "transfer") return numeric(`一个文件已下载 ${x} MB，还剩 ${y} MB。已下载部分占总量的几分之几？`,
				fraction(x, x + y), "先找到整个文件的大小。", `总量为 ${x + y} MB，用已下载量除以总量。`, "比例的基准");
			switch (mode) {
				case 0: return numeric(`1/${a} + 1/${a * 2} = ?`, fraction(3, a * 2), "把第一项的分母扩大为原来的两倍。",
					`1/${a} = 2/${a * 2}，两项共有 3 个 1/${a * 2}。`, "分数通分");
				case 1: return numeric(`−${a} − (−${a + b}) = ?`, b, "减去一个负数相当于加上它的相反数。",
					`−${a} + ${a + b} = ${b}。`, "负号");
				case 2: return numeric(`${a * 20} 的 ${b * 5}% 是多少？`, a * b, "把百分数改写成分母为 100 的分数。",
					`${a * 20} × ${b * 5}/100 = ${a * b}。`, "百分比");
				default: return numeric(`${a}/${a + 1} 的倒数是多少？`, fraction(a + 1, a), "两个数互为倒数时乘积为 1。",
					"交换分子和分母，相乘就能约成 1。", "倒数");
			}
		}
		case "algebra": {
			if (kind === "explain") return pick(`要从 −${x}t < ${x * y} 解出 t，哪一步正确？`,
				`同时除以 −${x}，得到 t > −${y}`, [`同时除以 −${x}，得到 t < −${y}`, `得到 t > ${y}`],
				"想想在数轴上取相反数会怎样改变左右顺序。", "不等式两边同除以负数时，大小关系反转。", "不等号方向");
			if (kind === "transfer") return numeric(`打印店收固定费用 ${x} 元，每页 ${y} 元。一共支付 ${x + y * (x + 2)} 元，印了多少页？`,
				x + 2, "先扣除固定费用。", `总价减 ${x} 后，余下的 ${y * (x + 2)} 除以每页价格 ${y}。`, "列方程");
			switch (mode) {
				case 0: return numeric(`${a}x + ${b} = ${a * b + b}，求 x。`, b, "先消去常数项，再除以 x 的系数。",
					`两边减 ${b} 得 ${a}x = ${a * b}，所以 x = ${b}。`, "移项");
				case 1: return numeric(`展开 ${a}(x − ${b})，常数项是多少？`, -a * b, "括号外的数要乘到每一项。",
					`展开得 ${a}x − ${a * b}。常数项包括前面的负号。`, "分配律");
				case 2: return numeric(`化简 ${a + b}x − ${a}x + ${b}，x 的系数是多少？`, b, "只合并含 x 的项。",
					`${a + b} − ${a} = ${b}，常数项不影响一次项系数。`, "合并同类项");
				default: return numeric(`把 x² + ${2 * a}x + c 配成 (x + ${a})²，求 c。`, a * a, "展开等式右边。",
					`(x + ${a})² = x² + ${2 * a}x + ${a * a}。`, "配方");
			}
		}
		case "powers": {
			if (kind === "explain") return pick(`为什么 ${x}⁰ 等于 1？`, `${x}¹ ÷ ${x}¹ 既等于 1 又等于 ${x}^(1−1)`,
				["底数乘以 0 就得到 1", "只有正偶数的零次幂等于 1"], "写一个同底数幂相除的式子。",
				"同底数幂相除时指数相减，非零数除以自身等于 1。", "零指数");
			if (kind === "transfer") {
				const rounds = 2 + n % 6;
				return numeric(`一份浓度为 ${x} 的样品每轮稀释为原来的一半。${rounds} 轮后浓度是多少？`, fraction(x, 2 ** rounds),
					"每轮都乘同一个比例。", `连续稀释后浓度为 ${x} × 2^(−${rounds})。`, "指数衰减");
			}
			const exp = 2 + index % 3;
			switch (mode) {
				case 0: return numeric(`${a}^${exp} = ?`, a ** exp, "指数表示相同因子的个数。",
					`把 ${exp} 个 ${a} 相乘，得到 ${a ** exp}。`, "幂的意义");
				case 1: return numeric(`${a}^(−${exp}) = ?`, fraction(1, a ** exp), "负指数对应倒数。",
					`${a}^(−${exp}) = 1/(${a}^${exp})。`, "负指数");
				case 2: return numeric(`${a * a}^(1/2) = ?`, a, "寻找平方后等于底数的正数。",
					`${a} × ${a} = ${a * a}，正平方根为 ${a}。`, "分数指数");
				default: return numeric(`把 2^${a} × 2^${b} 写成 2^k，求 k。`, a + b, "展开两个连乘式，数一数共有几个 2。",
					`同底数幂相乘，指数相加，k = ${a} + ${b}。`, "指数相加");
			}
		}
		case "logs": {
			if (kind === "explain" && n % 2 === 0) return pick(`下面哪一项能解释 log_${x}(0) 为什么没有实数值？`,
				`${x} 的任意实数次幂都大于 0`, ["对数的底数必须小于 1", "对数的结果必须是正数"],
				"用指数式重写这个问题。", `不存在实数 t 使 ${x}^t = 0。真数必须严格为正。`, "对数定义域");
			if (kind === "explain") return pick(`怎样用 ${x} 和 1 检查 log_${x}(u + v) = log_${x}(u) + log_${x}(v) 是否恒成立？`,
				`令 u = ${x}，v = 1，左边大于 1，右边等于 1`, ["两个真数都为正就必然相等", "令 v = 0，左右两边都等于 1"],
				"比较底数和左边的真数。", "对数能把乘法转成加法，真数的加法没有这种性质。", "混淆乘积与和");
			if (kind === "transfer" && n % 2 === 0) {
				const k = n % 5 + 2;
				return numeric(`一棵完整的平衡三叉树，每个非叶节点都有三个孩子，所有叶子同深。若共有 ${3 ** k} 个叶子，从根到一个叶子经过几条边？`,
					k, "根节点在深度 0，每增加一层，该层节点数变为三倍。", `深度 d 满足 3^d = ${3 ** k}，所以 d = ${k}。`, "对数与树的深度");
			}
			if (kind === "transfer") {
				const rounds = 2 + n % 7;
				return numeric(`一个文件夹中有 ${x} 份文件，每轮将所有文件各复制一份。达到 ${x * 2 ** rounds} 份文件要几轮？`,
					rounds, "先求最终量与初始量的比，再从倍数倒推轮数。",
					`增长倍数是 ${2 ** rounds}，轮数为 log₂(${2 ** rounds}) = ${rounds}。`, "由倍数反推次数");
			}
			const base = [2, 3, 5, 10][index % 4]!;
			const exp = 1 + (index + 2) % 5;
			switch (mode) {
				case 0: return numeric(`log_${base}(${base ** exp}) = ?`, exp, "底数的多少次方等于括号内的数？",
					`${base}^${exp} = ${base ** exp}，所以对数是 ${exp}。`, "指数与对数互逆");
				case 1: return numeric(`log_${base}(1/${base ** exp}) = ?`, -exp, "先写出真数的倒数对应的指数。",
					`1/${base ** exp} = ${base}^(−${exp})。`, "小于 1 的真数");
				case 2: return numeric(`log_${base}(${base ** exp}) + log_${base}(${base ** 2}) = ?`, exp + 2,
					"可以先把两个真数相乘，也可以分别求出两个指数。", `两项分别等于 ${exp} 和 2，求和得 ${exp + 2}。`, "对数乘积法则");
				default: return numeric(`ln(${base ** (exp + 1)}) / ln(${base}) = ?`, exp + 1, "用换底公式，把分母中的真数作为新底数。",
					`等于 log_${base}(${base ** (exp + 1)})，即 ${exp + 1}。`, "对数换底");
			}
		}
		case "ln": {
			if (kind === "explain" && n % 2 === 0) return pick(`为何 ln(1/${x}) 小于 0？`,
				"e 大于 1，只有负指数才能把它变成 0 和 1 之间的数", ["真数为分数时对数一定为负", "ln 的底数小于 1"],
				"比较 e⁰ 和真数。", "e⁰ = 1，e^t 严格递增，所以真数在 (0,1) 时 t 小于 0。", "自然对数符号");
			if (kind === "explain") return pick(`比较 ${x} 个候选参数 t 的正似然 L(t)。为什么最大化 L(t) 和最大化 ln L(t) 可以选出同样的 t？`,
				"ln 严格递增，保留任意两个正数的大小顺序", ["所有正数的 ln 都为正", "ln 不会改变函数的数值"],
				"若 0 < a < b，比较 ln a 和 ln b。", "取对数可以改变数值和增长速度，但最大值所在的位置不变。", "单调性");
			if (kind === "transfer" && n % 3 === 0) return numeric(`传感器记录的值是 ln(原始值)。原始值变成原来的 e^${x} 倍，记录值增加了多少？`,
				x, "用新的记录值减去旧的记录值。", `设原始值为 u > 0，ln(u · e^${x}) − ln u = ${x}。`, "对数变化量");
			if (kind === "transfer" && n % 3 === 1) return numeric(`某量按初值的 e^(−${x}t) 倍衰减。它何时降至初值的 e^(−${x * y}) 倍？求 t。`,
				y, "两边同时取自然对数。", `−${x}t = −${x * y}，两边同除以 −${x} 得 t = ${y}。`, "自然对数解指数方程");
			if (kind === "transfer") return numeric(`独立试验的似然 L(p) = p^${x} · (1−p)^${y}，0 < p < 1。展开 ln L(p) 后，ln(1−p) 的系数是多少？`,
				y, "先把乘积写成对数之和，再把指数移到前面。", `ln L(p) = ${x} ln p + ${y} ln(1−p)。`, "从对数到似然");
			if (n % 16 === 4) return numeric(`${x} × ln(1) + ln(e) = ?`, 1, "先找出 e 的几次方分别等于 1 和 e。",
				`ln(1) = 0，ln(e) = 1，所以 ${x} × 0 + 1 = 1。`, "自然对数基准值");
			if (n % 16 === 5) return numeric(`${x} × ln(e) − ln(1) = ?`, x, "把 e 和 1 分别写成 e 的幂。",
				`ln(e) = 1，ln(1) = 0，所以 ${x} × 1 − 0 = ${x}。`, "自然对数基准值");
			switch (mode) {
				case 0: return numeric(`ln(e^(−${a})) = ?`, -a, "ln 与指数函数 e^t 互逆。",
					`使 e 的幂等于 e^(−${a}) 的指数为 −${a}。`, "自然对数互逆");
				case 1: return numeric(`e^(ln ${a}) = ?`, a, "ln 返回的是需要的指数。",
					`ln ${a} 就是使 e^t 等于 ${a} 的 t。`, "指数还原真数");
				case 2: return numeric(`ln(e^${a} / e^${a + b}) = ?`, -b, "同底数幂相除，指数相减。",
					`指数为 ${a} − ${a + b} = −${b}，再取 ln 得 −${b}。`, "对数商法则");
				default: return numeric(`ln((e^${a})^${b}) = ?`, a * b, "幂的幂要把指数相乘。",
					`ln((e^${a})^${b}) = ${b} × ln(e^${a}) = ${a * b}。`, "对数幂法则");
			}
		}
		case "functions": {
			if (kind === "explain") return pick(`若 f(t) = ${x}t + ${y}，从输出 u 恢复 t 应先做什么？`,
				`减去 ${y}`, [`加上 ${y}`, `乘以 ${x}`], "逆向撤销最后一步运算。", `先减 ${y} 再除以 ${x} 即可恢复输入。`, "反函数顺序");
			if (kind === "transfer") return numeric(`温度传感器输出 u = ${x}t + ${y}。当读数为 ${x * (y + 1) + y} 时，实际温度 t 是多少？`,
				y + 1, "从输出倒推输入。", `先减去偏移 ${y}，再除以倍率 ${x}。`, "反函数应用");
			switch (mode) {
				case 0: return numeric(`f(t) = ${a}t + 1，求 f(${b})。`, a * b + 1, "把 t 替换为给定的输入。", `${a} × ${b} + 1 = ${a * b + 1}。`, "函数代入");
				case 1: return numeric(`f(t) = t²，g(t) = t + ${a}，求 f(g(${b}))。`, (a + b) ** 2,
					"先算内层 g。", `g(${b}) = ${a + b}，再平方得到 ${(a + b) ** 2}。`, "复合顺序");
				case 2: return numeric(`f(t) = 1/(t − ${a})，哪个实数不能作为输入？`, a, "检查分母。", `当 t = ${a} 时分母为 0。`, "函数定义域");
				default: return numeric(`直线 y = ${a}x − ${b} 与 y 轴相交时 y 是多少？`, -b, "y 轴上的点满足 x = 0。", `代入 x = 0 得 y = −${b}。`, "截距");
			}
		}
		case "notation": {
			if (kind === "explain") return pick(`下标 i 从 ${x} 取到 ${x + y}，每次加 1，为什么共有 ${y + 1} 项？`,
				"起点和终点都要计入", ["下标必须从 1 开始", "终点不计入"], "列出最小的两个下标，再检查终点。",
				`相差 ${y} 步，算上起点就是 ${y + 1} 项。`, "端点计数");
			if (kind === "transfer") return numeric(`数组 a 的下标从 0 开始，aᵢ = i + 1。把下标从 ${x} 到 ${x + 2}（含）的三项相加得多少？`,
				3 * x + 6, "逐项代入下标。", `${x + 1} + ${x + 2} + ${x + 3} = ${3 * x + 6}。`, "下标偏移");
			switch (mode) {
				case 0: return numeric(`i 从 1 到 ${a}，求 Σ i。`, a * (a + 1) / 2, "把第一项和最后一项配对。",
					`连续正整数求和可用 ${a} × ${a + 1} / 2。`, "求和");
				case 1: return numeric(`i 从 ${a} 到 ${a + 2}，求 Π i。`, a * (a + 1) * (a + 2), "大写 Π 表示连乘。",
					`展开为 ${a} × ${a + 1} × ${a + 2}。`, "求和与连乘");
				case 2: return numeric(`i 从 0 到 ${a}，求常数项之和 Σ ${b}。`, (a + 1) * b, "从 0 开始要多算一项。",
					`共有 ${a + 1} 项，每项均为 ${b}。`, "起始下标");
				default: return numeric(`aᵢ = ${a}i − 1，求下标 i = ${b} 对应的项。`, a * b - 1, "把下标当成输入。", `${a} × ${b} − 1 = ${a * b - 1}。`, "下标含义");
			}
		}
		default: throw new Error("Unknown foundation skill");
	}
}

export function similar(skillId: string, seed: number, kind: Kind): number {
	const previous = question(skillId, seed, kind);
	const step = seed > 2_147_483_647 - 60 ? -1 : 1;
	for (let i = 1; i <= 60; i++) {
		const candidate = seed + i * step;
		const next = question(skillId, candidate, kind);
		if (next.error === previous.error && next.prompt !== previous.prompt) return candidate;
	}
	return seed;
}

export function question(skillId: string, seed: number, kind: Kind): Question {
	if (!Number.isSafeInteger(seed) || seed < 0) throw new Error("Invalid question seed");
	const n = Math.max(seed - 1, 0);
	if (skills.some(s => s.id === skillId && s.foundation)) return foundation(skillId, n, kind);
	const explain = kind === "explain", transfer = kind === "transfer";
	const x = 2 + n % 9, y = 2 + (n * 3) % 7, z = 1 + n % 4;
	const pick = choose.bind(null, n);
	switch (skillId) {
		case "logic":
			if (explain) return pick(`要推翻“每个整数都能被 ${x} 整除”，需要什么？`,
				"一个不能整除的反例", ["一个能整除的例子", "证明所有整数都不能被整除"],
				"想想全称命题的否定。", "仅有一个反例就足以推翻全称命题。", "全称命题");
			if (transfer) return numeric(`两门课分别允许编号 1 到 ${x}、${x - 1} 到 ${x + y} 的人报名，含端点。多少人同时符合？`,
				2, "只数两个区间重叠的整数。", `交集是 {${x - 1}, ${x}}。`, "区间交集");
			return numeric(`A 是 1 到 ${x + y} 的整数集合，B 是 1 到 ${x} 的整数集合，均含端点。A 中有多少元素不在 B 中？`, y,
				"B 是 A 的子集。", `从 A 的 ${x + y} 个元素中去掉 B 的 ${x} 个。`, "集合差");
		case "calculus":
			if (explain) return pick(`求 ln(${x}t + 1) 的导数时，为什么分子是 ${x}？`,
				"链式法则要求乘以内层的导数", ["对数会把常数移到分子", "导数一定等于原来的系数"],
				"分别看外层和内层的变化率。", `外层导数是 1/(${x}t+1)，内层导数是 ${x}。`, "漏乘内层导数");
			if (transfer) return numeric(`传感器读数为 ln(${x}t + 1)。在 t = ${y} 时，瞬时变化率是多少？`, fraction(x, x * y + 1),
				"先求导再代入。", `由链式法则，变化率为 ${x}/(${x}t+1)。`, "对数求导");
			return numeric(`f(t) = (${x}t + 1)²。求 f′(${y})。`, 2 * x * (x * y + 1), "外层平方求导后要乘内层导数。",
				`f′(t) = 2(${x}t + 1) × ${x}，代入 t = ${y}。`, "链式法则");
		case "integrals":
			if (explain) return pick(`计算从 1 到 ${x} 的定积分时，原函数里的常数 C 去了哪里？`,
				"两个端点相减时抵消", ["原函数要求 C 必须为 0", "常数只在上限出现"],
				"分别写出两个端点的值。", "两个端点都带有相同的 C。", "积分常数");
			if (transfer) return numeric(`每秒流入 2t 升水。从第 ${x} 秒到第 ${x + z} 秒共流入多少升？`, (x + z) ** 2 - x ** 2,
				"对流速在给定时间段内积分。", `原函数是 t²，因此总量为 ${x + z}² − ${x}²。`, "积分上下限");
			return numeric(`求 2t + ${y} 从 t = 0 到 t = ${x} 的定积分。`, x ** 2 + y * x, "分别对两项积分。",
				`原函数可取 t² + ${y}t。上限值减下限值为 ${x ** 2 + y * x}。`, "原函数");
		case "vectors":
			if (explain) return pick(`向量 (${x}, 1) 与 (1, −${x}) 为什么正交？`, "它们的内积为 0",
				["它们的和为零向量", "它们的长度不同"], "先计算对应分量的乘积。", `内积为 ${x} − ${x} = 0。`, "正交条件");
			if (transfer) return numeric(`两项特征值为 (${x}, ${y})，权重为 (2, −1)，截距为 3。线性预测值是多少？`, 2 * x - y + 3,
				"先做内积，再加截距。", `预测值是 2 × ${x} − ${y} + 3。`, "线性组合");
			return numeric(`计算 (${x}, −${y}) · (${z}, 2)。`, x * z - y * 2, "对应分量相乘后相加。",
				`${x} × ${z} − ${y} × 2 = ${x * z - y * 2}。`, "内积");
		case "matrices":
			if (explain) return pick(`A 是 ${x} × 3，B 是 3 × 2。为什么 AB 有 2 列？`, "B 每列与 A 的各行做内积，得到结果的一列",
				["A 有 2 列", "矩阵乘积总有 2 列"], "回忆乘积第 i 行第 j 列的来源。", "结果保留左边的行数和右边的列数。", "矩阵维度");
			if (transfer) return numeric(`X 是 ${x + 10} × ${y} 的数据矩阵。X 的转置与 X 相乘得到的矩阵有多少个元素？`,
				y * y, "写出 Xᵀ 的形状，再约去内侧维度。", `XᵀX 为 ${y} × ${y}，共 ${y * y} 项。`, "转置与维度");
			return numeric(`A 的第 1 行为 [${x}, 2]，B 的第 2 列为 [3, ${y}]ᵀ。求 AB 的第 1 行第 2 列。`, x * 3 + y * 2,
				"把这一行与这一列做内积。", `${x} × 3 + 2 × ${y} = ${x * 3 + y * 2}。`, "行列相乘");
		case "gradients":
			if (explain) return pick(`对 f(x,y) = xy 沿 x 求偏导，固定 y 为 ${y} 是什么意思？`,
				`沿直线 y = ${y} 改变 x`, ["让 x 和 y 同时变化", "沿 x 固定的直线改变 y"],
				"偏导只考察一个方向的变化。", "求 x 偏导时把 y 当作常数。", "固定其他变量");
			if (transfer) return numeric(`损失为 (a + ${x}b)²。在 a = ${y}、b = 1 处，梯度中对应 b 的分量是多少？`,
				2 * x * (x + y), "固定 a，结合链式法则。", `对 b 求偏导得到 2(a + ${x}b) × ${x}。`, "梯度的分量");
			return numeric(`f(u,v) = u² + uv。在 (${x}, ${y}) 处，f 对 u 的偏导是多少？`, 2 * x + y,
				"把 v 当作常数。", `对 u 的偏导是 2u + v，代入得 ${2 * x + y}。`, "偏导数");
		case "probability":
			if (explain) return pick(`已知 B 发生，P(B) = 1/${x}，为何 P(A|B) 要除以 P(B)？`,
				"把 B 作为新的样本空间，让其中的总概率为 1", ["因为 A 与 B 一定独立", "条件概率一定比原概率大"],
				"考虑已知 B 发生后，B 本身的概率。", "在 B 内重新归一化，分子取 A 与 B 的交集概率。", "条件概率分母");
			if (transfer) return numeric(`某缓存共收到 50 次请求，其中 ${x + y} 次是读请求，读请求中 ${x} 次命中。随机选一次读请求，命中概率是多少？`,
				fraction(x, x + y), "限定在读请求中抽取。", `分母是读请求数 ${x + y}，分子为 ${x}。`, "条件样本空间");
			return numeric(`从 1 到 ${2 * x} 的整数中等概率抽一个，已知抽到偶数。抽到 2 的概率是多少？`, fraction(1, x),
				"先数符合条件的偶数。", `共 ${x} 个偶数，2 占其中一个。`, "条件概率");
		case "statistics":
			if (explain) return pick(`概率密度在一个区间恒为 ${x}，为何仍可能是合法密度？`, "密度可大于 1，总面积必须为 1",
				["概率可以大于 1", "区间长度不影响概率"], "把密度乘以区间长度。", "密度是单位长度上的概率强度。", "密度与概率");
			if (transfer) return numeric(`等待时间在 [0, ${x + y}] 上均匀分布。等待不超过 ${x} 的概率是多少？`, fraction(x, x + y),
				"均匀密度下概率与区间长度成正比。", `目标区间长 ${x}，总区间长 ${x + y}。`, "分布面积");
			return numeric(`随机变量等概率取 0 和 ${2 * x}。求方差。`, x ** 2, "先求平均，再平均两项偏差的平方。",
				`期望为 ${x}，两个偏差分别为 ±${x}，平方均为 ${x ** 2}。`, "方差");
		case "estimation":
			if (explain) return pick(`${x} 次独立试验的联合概率，为什么取对数后可以按试验分开相加？`,
				"独立性给出乘积，对数把乘积拆为和", ["独立事件的概率直接相加", "对数能把和化为积"],
				"先写出独立事件同时发生的概率。", "每一项的对数概率都贡献一个加数。", "对数似然");
			if (transfer) return numeric(`同一缓存中 ${x} 次命中、${y} 次未命中。假设每次独立且命中概率相同，求命中率的最大似然估计。`,
				fraction(x, x + y), "把命中看作一次成功的伯努利试验。", `最优参数为命中数除以总请求数，即 ${x}/${x + y}。`, "伯努利估计");
			return numeric(`对数似然为 ${x} ln p + ${y} ln(1−p)，0 < p < 1。令导数为 0，求 p。`,
				fraction(x, x + y), "第二项求导时注意负号。", `${x}/p = ${y}/(1−p)，交叉相乘得 ${x + y}p = ${x}。`, "似然求导");
		case "optimization":
			if (explain) return pick(`梯度为 −${x}，学习率为正。梯度下降为何增大参数？`,
				"更新时减去一个负数", ["梯度永远指向损失下降的方向", "负梯度要求把学习率设为负数"],
				"写出参数更新公式。", "参数减去学习率乘梯度，负梯度会产生正的增量。", "更新方向");
			if (transfer) return numeric(`模型预测为 ${x}，观测为 ${y}。使用单样本平方损失（不乘 1/2），损失是多少？`, (x - y) ** 2,
				"计算预测误差的平方。", `(${x} − ${y})² = ${(x - y) ** 2}。`, "平方损失");
			return numeric(`当前参数为 ${x}，梯度为 ${2 * y}，学习率为 1/2。梯度下降一步后参数是多少？`,
				x - y, "沿梯度反方向移动。", `${x} − (1/2) × ${2 * y} = ${x - y}。`, "梯度下降");
		default: return codeQuestion(skillId, n, kind);
	}
}

function codeQuestion(skillId: string, n: number, kind: Kind): Question {
	const explain = kind === "explain", transfer = kind === "transfer";
	const x = 2 + n % 12, y = 2 + n % 7;
	const pick = choose.bind(null, n);
	switch (skillId) {
		case "c-basics":
			if (explain) return pick(`为什么 C 中 double x = ${2 * x + 1} / 2; 的结果没有小数部分？`,
				"除法的两个操作数都是整数", ["double 只能保存整数", "赋值会自动四舍五入"], "先看赋值右边的类型。",
				"整数先完成除法，再把结果转换成 double。", "整数除法");
			if (transfer) return numeric(`每个完整数据块需要 ${y} 字节。C 中 int blocks = ${x * y + 1} / ${y}; 得到多少块？`, x,
				"余下的字节不能组成完整块。", `${x * y + 1} 除以 ${y} 商为 ${x}，余 1。`, "完整分组");
			return numeric(`执行 C 代码 int a = ${x}; for (int i = 0; i < ${y}; i++) a += 2; 后 a 是多少？`,
				x + 2 * y, "数清从 0 开始的迭代次数。", `循环 ${y} 次，每次增加 2。`, "循环边界");
		case "pointers":
			if (explain) return pick(`int v = ${x}; int *p = &v; 为什么 *p = 1; 会改变 v？`, "p 保存 v 的地址，*p 访问 v",
				["p 是 v 的数值副本", "给 *p 赋值会改变 p 的地址"], "区分 p 与 *p。", "沿 p 指向的地址写入，改变的是该地址中的对象。", "解引用");
			if (transfer) return numeric(`int a = ${x}, b = ${x + y}; int *p = &a; int **q = &p; *q = &b; **q += ${y}; 此时 b 为多少？`,
				x + 2 * y, "先画出 *q 赋值后的指向。", `*q 改写 p，新的路径为 q → p → b，b 增加 ${y}。`, "二级指针改向");
			return numeric(`int v = ${x}; int *p = &v; int **q = &p; **q += ${y}; 执行后 v 是多少？`, x + y,
				"先沿 q 到 p，再从 p 到目标对象。", `**q 就是 v，故 v 变为 ${x} + ${y}。`, "二级指针");
		case "arrays":
			if (explain) return pick(`为什么 C 中 char a[${x + 1}] 最多存放 ${x} 个单字节字符组成的字符串？`,
				"还要给末尾空字符留一个字节", ["第 0 项不能使用", "所有字符占两个字节"], "字符串如何标记结束？",
				"末尾空字符占一个字节，strlen 不计这一字节。", "字符串终止符");
			if (transfer) return numeric(`两个不含空字符的 ASCII 片段分别长 ${x} 和 ${y} 字节。拼成一个 C 字符串至少需多少字节？`,
				x + y + 1, "只保留一个末尾标记。", `${x} + ${y} + 1 = ${x + y + 1}。`, "缓冲区容量");
			return numeric(`int a[] = {${x}, ${x + y}, ${y}}; 则 *(a + 1) 是多少？`, x + y, "a 指向下标 0 的元素。",
				`*(a + 1) 等价于 a[1]，即第二项 ${x + y}。`, "数组偏移");
		case "memory":
			if (explain) return pick(`p 指向成功分配的 ${x} 个 int。执行 int *q = p; free(p); 后为什么不能读 *q？`,
				"q 指向的对象生命周期已经结束", ["q 自动变成空指针", "只有 p 被释放，q 可以继续读"],
				"想想共享同一块内存的两个地址。", "释放的是内存块，其他别名也不能再解引用。", "生命周期");
			if (transfer) return numeric(`链表有 ${x} 个单独分配的节点，每个节点有一个独立分配的字符串。全部释放共需调用几次 free？`,
				2 * x, "列出每个节点拥有的分配。", `每个节点先释放字符串再释放节点，共 2 × ${x} 次。`, "所有权");
			return numeric(`假设 sizeof(int) 为 4。int *p = malloc(${x} * sizeof *p); 请求多少字节？`,
				4 * x, "sizeof *p 给出单个元素大小。", `请求 ${x} × 4 字节。`, "内存大小");
		case "linux": {
			const name = `task${x}`;
			if (explain) return pick(`为什么在 Linux 终端用 ./${name} 启动当前目录中的文件？`,
				"./ 明确指定当前目录", ["./ 会自动重新编译", "./ 能增加可执行权限"], "单个点代表哪个目录？", "路径包含斜杠，直接指定当前目录下的文件。", "相对路径");
			if (transfer) return pick(`已位于项目根目录，程序在 bin/${name}，哪个命令能直接运行它？`,
				`./bin/${name}`, [`cd bin/${name}`, `./${name}`], "从当前目录出发，逐层写出相对路径。",
				"从当前目录进入 bin 子目录再定位程序名。", "程序路径");
			if (n % 4 === 1) return pick(`想查看当前目录下 ${name} 文件的权限和所有者，选择哪个命令？`, `ls -l ${name}`,
				[`cat ${name}`, `cd ${name}`], "要查看文件属性，无需输出文件内容。", "ls 的 -l 选项会显示权限、所有者和文件大小等信息。", "文件属性");
			if (n % 4 === 2) return pick(`项目有 main.c 和 ${name}.c 两个源文件。如何单独编译后者得到 ${name}.o，留待稍后链接？`,
				`gcc -c ${name}.c -o ${name}.o`, [`gcc -E ${name}.c`, `gcc -S ${name}.c`], "区分预处理、生成汇编和生成目标文件。",
				"-c 生成可供链接的目标文件，-S 停在汇编源码，-E 停在预处理。", "目标文件");
			if (n % 4 === 3) return pick(`当前目录是 /home/student/${name}/src，怎样进入同一项目的 /home/student/${name}/tests 目录？`,
				"cd ../tests", ["cd ./tests", "cd /tests"], "先回到共同的父目录。", ".. 表示父目录，接着进入 tests 子目录。", "切换目录");
			return pick(`要把 ${name}.c 编译、链接成带调试信息的可执行文件 ${name}，应选哪个命令？`,
				`gcc -g ${name}.c -o ${name}`, [`gcc -g -c ${name}.c -o ${name}`, `gcc -E ${name}.c`],
				"检查有无在链接前停止的选项。", "-g 生成调试信息，-o 指定输出，-c 只编译不链接，-E 只做预处理。", "编译与链接");
		}
		case "debugging":
			if (explain) return pick(`GDB 在第 ${x} 行赋值语句上命中断点。为什么变量仍是旧值？`, "停下时这条语句还没执行",
				["断点会撤销最近一次赋值", "GDB 中变量都是常量"], "回忆断点与执行顺序。", "通常会在执行该行之前停下，可以用 next 执行后再次检查。", "断点时机");
			if (transfer) return pick(`程序在第 ${x} 层调用中停下。要查看调用栈，选哪个 GDB 命令？`,
				"backtrace", ["continue", "next"], "要查看函数调用路径，保持暂停。", "backtrace 显示当前调用栈，也可简写为 bt。", "调用栈");
			if (n % 3 === 1) return pick(`在第 ${x} 行命中断点后，要检查变量 count 的当前值，应执行哪条 GDB 命令？`, "print count", ["break count", "next"],
				"需要检查表达式的值，保持程序暂停。", "print 会求出表达式的当前值并显示，简写为 p。", "检查变量");
			if (n % 3 === 2) return pick(`停在第 ${x} 行的函数调用处。希望执行这一行但不进入被调函数逐行跟踪，应使用哪个 GDB 命令？`, "next", ["step", "continue"],
				"区分逐行执行、进入函数和继续运行。", "next 通常会跨过函数调用，step 会尝试进入有调试信息的函数。", "单步调试");
			return pick(`在 GDB 中给 main.c 第 ${x} 行设置断点，应输入什么？`, `break main.c:${x}`,
				[`list main.c:${x}`, `print ${x}`], "区分停下、列出源码和查看表达式。",
				"break 接受文件名和行号，list 仅列出源代码。", "设置断点");
		case "python":
			if (explain) return pick(`为什么 range(0, ${x}) 不会产生 ${x}？`, "终点不包含在范围中",
				["所有下标从 1 开始", "range 只能产生偶数"], "列出最后两项。", `默认步长为 1，最后一项为 ${x - 1}。`, "左闭右开");
			if (transfer) return numeric(`Python 中 samples = list(range(100))，len(samples[${x}:${x + y}]) 是多少？`, y, "切片不包含结束下标。",
				`长度是结束下标减开始下标，即 ${y}。`, "列表切片");
			return numeric(`Python 表达式 sum(range(${x}, ${x + 3})) 的值是多少？`, 3 * x + 3, "先列出 range 中的整数。",
				`${x} + ${x + 1} + ${x + 2} = ${3 * x + 3}。`, "range 端点");
		case "numpy":
			if (explain) return pick(`X 形状为 (${x}, 3)，w 形状为 (3,)。为什么 X @ w 每行只得到一个数？`,
				"每行与 w 做一次内积", ["@ 只取第一列", "@ 将每列的元素相加"], "比较 @ 和 * 的语义。", "矩阵向量乘法会对特征维度求和。", "矩阵与逐元素乘法");
			if (transfer) return numeric(`特征向量 np.array([${x}, ${y}])，权重 np.array([2, -1])。第二个权重增加 1 后，内积预测值增加多少？`, y,
				"只看第二项的变化。", `第二项贡献改变 ${y} × 1。`, "权重敏感性");
			return numeric(`NumPy 中 np.array([${x}, ${y}]) @ np.array([1, 2]) 的值是多少？`, x + 2 * y,
				"两个一维数组用 @ 做内积。", `${x} + 2 × ${y} = ${x + 2 * y}。`, "NumPy 内积");
		default: throw new Error("Unknown skill");
	}
}
