import type { Question } from "./bank.ts";

export type Checkpoint = "place" | "sign" | "inverse";

export const checkpointSkills: Record<Checkpoint, string> = {
	place: "powers",
	sign: "arithmetic",
	inverse: "arithmetic",
};

// Each follow-up isolates one operation. Keep decimal digits as strings so
// both the displayed number and the exact answer survive a round trip.
function decimal(digit: number, places: number) {
	return "0." + "0".repeat(places - 1) + digit;
}

export function checkpointQuestion(focus: Checkpoint, seed: number): Question {
	if (!Number.isSafeInteger(seed) || seed < 0) throw new Error("Invalid question seed");
	const n = Math.max(0, seed - 1);
	const variant = n % 4, index = Math.floor(n / 4);
	const a = 2 + index % 11, b = 3 + index % 7;
	const numeric = (prompt: string, answer: string | number, hint: string, explanation: string, error: string): Question =>
		({ prompt, answer: String(answer), hint, explanation, error });

	switch (focus) {
		case "place": {
			const places = 2 + (index + 2) % 5;
			const unit = decimal(1, places), digit = 2 + (index + variant) % 8;
			switch (variant) {
				case 0: {
					const denominator = 10 ** places;
					return numeric(`10^(−${places}) = ?`, `1/${denominator}`,
						`先算 10^${places}，再取倒数。`,
						`10^${places} = ${denominator}，所以 10^(−${places}) = 1/${denominator}。写成小数是 ${unit}，数字 1 在小数点后第 ${places} 位。`,
						"负指数与小数位数");
				}
				case 1: {
					const result = decimal(digit, places);
					return numeric(`把 ${decimal(digit, places - 1)} 的小数点向左移一位，结果是多少？`, result,
						"小数点向左移一位，数值缩小为原来的 1/10。",
						`数字 ${digit} 从小数点后第 ${places - 1} 位移到第 ${places} 位，得到 ${result}。`, "小数点左移");
				}
				case 2: return numeric(`把 ${unit} 写成 10^k，求 k。`, -places,
					"从 1 开始，每除以 10 一次，指数就减 1。",
					`数字 1 在小数点后第 ${places} 位。从 1 开始连续除以 10 共 ${places} 次，所以 k = −${places}。`, "小数位数与指数");
				default: return numeric(`${digit} × 10^(−${places}) = ?`, decimal(digit, places),
					`把 ${digit} 的小数点向左移 ${places} 位。`,
					`10^(−${places}) 表示 ${unit}。取 ${digit} 个这样的数，得到 ${decimal(digit, places)}。`, "小数的位值");
			}
		}
		case "sign":
			switch (variant) {
				case 0: return numeric(`−(−${a}) = ?`, a, "括号外的负号表示取相反数。",
					`−${a} 的相反数是 ${a}。`, "负数的相反数");
				case 1: return numeric(`${a} − (−${b}) = ?`, a + b, "减去一个数，等于加上它的相反数。",
					`减去 −${b} 相当于加上 ${b}，所以 ${a} + ${b} = ${a + b}。`, "减去负数");
				case 2: return numeric(`−(${a} + ${b}) = ?`, -(a + b), "先算括号里的和，再取相反数。",
					`括号里的和是 ${a + b}，取相反数得到 −${a + b}。`, "括号前的负号");
				default: return numeric(`−(${a} − ${a + b}) = ?`, b, "先判断括号里的差是正数还是负数。",
					`${a} − ${a + b} = −${b}，再取相反数得到 ${b}。`, "括号前的负号");
			}
		case "inverse": {
			const fraction = `${a}/${a + 1}`, inverse = `${a + 1}/${a}`;
			const hint = "两个数互为倒数时，乘积为 1。";
			switch (variant) {
				case 0: return numeric(`${fraction} 的倒数是多少？`, inverse, hint,
					`交换分子和分母，得到 ${inverse}。验算得 ${fraction} × ${inverse} = 1。`, "分数的倒数");
				case 1: return numeric(`${a} 的倒数是多少？`, `1/${a}`, hint,
					`把 ${a} 写成 ${a}/1，交换分子和分母，得到 1/${a}。`, "整数的倒数");
				case 2: return numeric(`${inverse} × x = 1，求 x。`, fraction, hint,
					`要使乘积等于 1，就取 ${inverse} 的倒数，所以 x = ${fraction}。`, "乘积为一");
				default: return numeric(`1/${a} 的倒数是多少？`, a, hint,
					`因为 1/${a} × ${a} = 1，所以它的倒数是 ${a}。`, "单位分数的倒数");
			}
		}
		default: throw new Error("Unknown checkpoint");
	}
}
