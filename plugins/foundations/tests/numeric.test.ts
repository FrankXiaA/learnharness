import assert from "node:assert/strict";
import { test } from "node:test";
import { grade, numericComparison, question } from "../src/bank.ts";

const item = { ...question("arithmetic", 1, "standard"), answer: "1/10000" };

test("exact decimal, scientific, percentage and power-of-ten forms grade identically", () => {
	for (const input of [
		"1/10000", "2/20000", "-1/-10000", "0.0001", ".000100", "1e-4", "+1.00E−4", "100e-6",
		"10^-4", "10^(−4)", "10 ^ ( -4 )", "１０＾（－４）", "0.01%", "１Ｅ－２ ％",
	]) {
		assert.equal(numericComparison(item.answer, input), "equal", input);
		assert.equal(grade(item, input), true, input);
	}
	assert.equal(numericComparison("-10^(-4)", "-.01%"), "equal");
	assert.equal(numericComparison("10^(+3)", "1e+3"), "equal");
	assert.equal(numericComparison("-½", "-50%"), "equal");
	assert.equal(numericComparison("0", "-0.00e-128"), "equal");
	assert.equal(numericComparison("9007199254740993", "9.007199254740993e15"), "equal");
	assert.equal(numericComparison("9007199254740993", "9.007199254740992e15"), "other");
});

test("the magnitude diagnosis follows the submitted answer and cannot turn a near miss into a pass", () => {
	for (const [input, result] of [
		["0.001", "too-large-10"], ["0.00001", "too-small-10"],
		["1%", "too-large-100"], ["10^-6", "too-small-100"],
		["10000", "reciprocal"], ["1/-10000", "sign"],
		["0.000100000000000000001", "other"], ["0.00099999999999999999", "other"],
		["0", "other"], ["-0.001", "other"],
	] as const) {
		assert.equal(numericComparison(item.answer, input), result, input);
		assert.equal(grade(item, input), false, input);
	}
	assert.equal(numericComparison("-1/30", "1/-3"), "too-large-10");
	assert.equal(numericComparison("-3", "-0.03"), "too-small-100");
	assert.equal(numericComparison("1/-3", "-3"), "reciprocal");
	assert.equal(numericComparison("1/10", "10"), "reciprocal");
	assert.equal(numericComparison("0", "1e-128"), "other");
	assert.equal(numericComparison("-1", "-1"), "equal");
});

test("the bounded parser rejects malformed numbers and expressions on either side", () => {
	for (const invalid of [
		"", " ", ".", "1/0", "1/-0", "0/0", "Infinity", "NaN", "1.2.3", "0x10",
		"1e", "1e+", "1ee-4", "1e1.5", "1 e-4", "1e999999999", "1e-129", "10^(129)",
		"2^-4", "10^(-4", "10^-4)", "10^()", "10^(-2-2)", "10**-4", "10⁻⁴", "2²", "1½",
		"0.01%%", "1/2%", "10^-4%", "1%+2", "1/10000 + 0", "1".repeat(129),
	]) {
		assert.equal(numericComparison(item.answer, invalid), "invalid", invalid);
		assert.equal(numericComparison(invalid, item.answer), "invalid", invalid);
		assert.equal(grade(item, invalid), false, invalid);
	}
});

test("multiple choice still requires the selected label, even for equivalent numbers", () => {
	const choice = { ...item, choices: [item.answer, "1/1000"] };
	assert.equal(grade(choice, item.answer), true);
	assert.equal(grade(choice, "1e-4"), false);
});
