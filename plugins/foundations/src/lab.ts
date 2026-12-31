// These original exercises are plain text until the learner runs a downloaded
// file. Nothing in this view evaluates code or awards mastery for a download.
const labs = [
	{
		title: "18-613 · C 字符串与内存所有权",
		task: "给日志工具写一个截取函数。按字节从 start 起复制至多 count 个字符，返回独立的堆字符串。先画出原串、结果和终止符，标出谁负责释放内存。",
		check: "在 Linux 或 WSL 中使用支持 AddressSanitizer 的 GCC 或 Clang。调试时在 copy_window 处设断点，检查空串和超长请求为什么不会越界。",
		file: "copy_window.c",
		command: "cc -std=c11 -Wall -Wextra -g -fsanitize=address,undefined -fno-omit-frame-pointer copy_window.c -o copy_window && ./copy_window",
		source: String.raw`#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

// src 为合法 C 字符串或 NULL。start 从 0 开始，count 按字节计。
// 从 start 复制至多 count 字节，遇到串尾提前结束，补 '\0'。
// src 为 NULL、start 超过串长或分配失败时返回 NULL。
// 即便结果为空，也要返回可由调用者 free 的新字符串。不得修改 src。
char *copy_window(const char *src, size_t start, size_t count) {
    // TODO 只修改此函数。思考 count 为 SIZE_MAX 时如何避免溢出。
    (void)src; (void)start; (void)count;
    return NULL;
}

static void check(const char *src, size_t start, size_t count, const char *want) {
    char *got = copy_window(src, start, count);
    if (want ? (!got || strcmp(got, want) != 0) : got != NULL) {
        fprintf(stderr, "Failed at start=%zu, count=%zu\n", start, count);
        exit(EXIT_FAILURE);
    }
    free(got);
}

int main(void) {
    check("cache", 1, 3, "ach");
    check("cache", 2, SIZE_MAX, "che");
    check("cache", 5, 2, "");
    check("cache", 3, 0, "");
    check("", 0, 0, "");
    check("cache", 6, 0, NULL);
    check(NULL, 0, 1, NULL);

    char input[] = "miss";
    char *result = copy_window(input, 0, 4);
    if (!result || strcmp(input, "miss") || strcmp(result, "miss")) return EXIT_FAILURE;
    result[0] = 'k';
    if (strcmp(input, "miss") || strcmp(result, "kiss")) return EXIT_FAILURE;
    free(result);
    puts("C checks passed");
    return EXIT_SUCCESS;
}
`,
	},
	{
		title: "18-661 · NumPy 线性回归",
		task: "缓存访问的耗时能用一条直线拟合吗？在纸上对损失函数 ‖Xw − y‖² / (2n) 求梯度，再用 NumPy 向量运算写出一次梯度下降，保留原始权重。",
		check: "在已安装 NumPy 的 Python 3 环境运行。测试通过后比较两种学习率下的损失，说明为什么步子过大可能越走越远。再换一组含噪数据验证。",
		file: "latency_step.py",
		command: "python3 latency_step.py",
		source: `import numpy as np


def step(X, y, w, lr):
    """对损失 ||Xw - y||² / (2n) 做一次全批量梯度下降。
    X 的形状为 (n, d)，y 为 (n,)，w 为 (d,)，lr 为标量。
    返回形状为 (d,) 的新权重，不修改输入。请用向量运算。
    """
    # TODO 对照手写推导，检查每个中间量的形状。
    raise NotImplementedError


def check(X, y, w, lr, expected):
    before = [a.copy() for a in (X, y, w)]
    result = step(X, y, w, lr)
    if not isinstance(result, np.ndarray) or result.shape != w.shape:
        raise AssertionError("Expected an ndarray with the same shape as w")
    np.testing.assert_allclose(result, expected, atol=1e-10)
    for old, current in zip(before, (X, y, w)):
        np.testing.assert_array_equal(current, old)


if __name__ == "__main__":
    # 第一列为截距项，第二列为缓存未命中次数。y 是模拟耗时。
    X = np.array([[1., 0.], [1., 1.], [1., 2.]])
    y = np.array([1., 3., 5.])
    check(X, y, np.zeros(2), 0.3, [0.9, 1.3])
    check(X, y, np.array([1., 2.]), 0.3, [1., 2.])
    check(np.array([[2.], [4.]]), np.array([3., 5.]), np.ones(1), 0.1, [1.3])
    print("NumPy checks passed")
    for lr in (0.3, 1.0):
        w = np.zeros(2)
        for i in range(8):
            loss = np.mean((X @ w - y) ** 2) / 2
            print(f"lr={lr} step={i} loss={loss:.4f}")
            w = step(X, y, w, lr)
`,
	},
];

const statements = ["int x = 10;", "int *p = &x;", "int **q = &p;", "**q = 20;"];
const explanations = [
	"先读代码。每前进一步，栈示意图就会显示执行完这一行后的局部变量。箭头表示指向。",
	"x 存放整数 10。&x 表示它的地址。",
	"p 存放 &x。沿 p 找到的 *p 就是 x。",
	"q 存放 &p。沿着两条箭头找到 **q，再预测最后一行执行后的结果。",
];

export function renderLab(container: HTMLElement): void {
	const doc = container.ownerDocument;
	function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = "") {
		const node = doc.createElement(tag);
		if (text) node.textContent = text;
		if (cls) node.className = cls;
		return node;
	}
	const root = el("section", "", "fd-lab");
	const trace = el("section", "", "fd-trace");
	const status = el("span", "", "fd-lab-count");
	const title = el("h3", "18-613 · 指针追踪");
	title.append(status);
	const diagram = el("div", "", "fd-lab-diagram");
	const lines = el("ol");
	const rows = statements.map(statement => {
		const line = el("li");
		line.append(el("code", statement));
		lines.append(line);
		return line;
	});
	const cells = el("div", "", "fd-lab-cells");
	cells.setAttribute("role", "group");
	cells.setAttribute("aria-label", "局部变量栈示意，用符号表示地址，箭头表示指向");
	diagram.append(lines, cells);
	const feedback = el("p");
	feedback.setAttribute("role", "status");
	const controls = el("form");
	const label = el("label", "执行最后一行后，x 的值是多少？");
	const input = el("input");
	input.type = "text";
	input.inputMode = "numeric";
	input.autocomplete = "off";
	input.maxLength = 12;
	input.placeholder = "输入整数";
	label.append(input);
	const back = el("button", "上一步", "fd-btn");
	const next = el("button", "下一步", "fd-btn primary");
	const reset = el("button", "重置", "fd-btn");
	back.type = reset.type = "button";
	next.type = "submit";
	controls.append(label, back, next, reset);
	trace.append(title, diagram, feedback, controls);
	root.append(trace);

	let step = 0;
	function show(index: number) {
		step = index;
		const predict = step === 3;
		const done = step === 4;
		status.textContent = "第 " + step + " / 4 步";
		rows.forEach((row, i) => {
			if (i === step - 1) row.setAttribute("aria-current", "step");
			else row.removeAttribute("aria-current");
		});
		cells.replaceChildren();
		for (const [name, value, declared] of [
			["int **q", "&p", 3], ["int *p", "&x", 2], ["int x", done ? "20" : "10", 1],
		] as const) {
			const box = el("div", "", "fd-lab-cell");
			box.append(el("code", name), el("strong", step >= declared ? value : "—"));
			box.classList.toggle("written", step === declared || (done && declared === 1));
			cells.append(box);
			if (declared > 1) cells.append(el("span", step >= declared ? "→" : ""));
		}
		back.disabled = step === 0;
		next.disabled = done;
		next.textContent = predict ? "验证并执行" : done ? "已完成" : "下一步";
		label.hidden = input.disabled = !predict;
		feedback.textContent = done
			? (Number(input.value) === 20 ? "预测正确。" : "再沿箭头走一遍。") +
				" *q 是 p，**q 是 x。赋值把 x 从 10 改为 20，p 和 q 存放的地址都没变。"
			: explanations[step]!;
		input.value = "";
		if (predict) input.focus();
	}
	controls.addEventListener("submit", event => {
		event.preventDefault();
		if (step === 3 && !/^[+-]?\d+$/.test(input.value.trim())) {
			feedback.textContent = "先填入你预测的整数，再执行最后一行。";
			input.focus();
			return;
		}
		if (step < 4) show(step + 1);
	});
	back.addEventListener("click", () => show(Math.max(0, step - 1)));
	reset.addEventListener("click", () => show(0));
	show(0);

	root.append(el("h3", "本地编程实验"), el("p", "每份文件都含起始代码和测试。先阅读，再在 VS Code 中完成 TODO，在文件所在目录手动运行命令。实验室不会执行代码，练习结果也不计入掌握等级。"));
	for (const lab of labs) {
		const task = el("details");
		const preview = el("details");
		const code = el("pre", lab.source);
		code.tabIndex = 0;
		preview.append(el("summary", "预览 " + lab.file), code);
		const save = el("button", "下载 " + lab.file, "fd-btn");
		save.type = "button";
		save.addEventListener("click", () => {
			const url = URL.createObjectURL(new Blob([lab.source], { type: "text/plain;charset=utf-8" }));
			try {
				const link = el("a");
				link.href = url;
				link.download = lab.file;
				link.click();
			} finally { URL.revokeObjectURL(url); }
		});
		task.append(el("summary", lab.title), el("p", lab.task), preview, el("p", lab.check), el("pre", lab.command), save);
		root.append(task);
	}
	container.replaceChildren(root);
}
