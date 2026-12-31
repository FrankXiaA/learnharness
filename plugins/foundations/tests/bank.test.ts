import assert from "node:assert/strict";
import { test } from "node:test";
import { grade, question, similar, skills } from "../src/bank.ts";

test("the curriculum is in prerequisite order and shares foundations across courses", () => {
	const available = new Set<string>();
	for (const s of skills) {
		assert.ok(!available.has(s.id), s.id);
		for (const p of s.prereqs) assert.ok(available.has(p), s.id + " requires " + p);
		assert.ok(s.title && s.example && s.lesson);
		if (s.foundation) assert.deepEqual(s.courses, ["18-665", "18-661"]);
		assert.ok(!s.courses.includes("18-989"));
		available.add(s.id);
	}
});

test("every skill has reproducible, gradable variants and focused retries", () => {
	for (const s of skills) {
		for (const kind of ["standard", "explain", "transfer"] as const) {
			const prompts = new Set<string>();
			for (let seed = 1; seed <= 100; seed++) {
				const q = question(s.id, seed, kind);
				assert.deepEqual(q, question(s.id, seed, kind));
				assert.ok(q.prompt && q.answer && q.hint && q.explanation && q.error);
				assert.doesNotMatch(JSON.stringify(q), /undefined|NaN|Infinity/);
				assert.equal(grade(q, q.answer), true, q.prompt);
				assert.equal(grade(q, ""), false);
				if (q.choices) {
					assert.equal(new Set(q.choices).size, q.choices.length);
					assert.deepEqual(q.choices.filter(choice => grade(q, choice)), [q.answer]);
				}
				const retry = question(s.id, similar(s.id, seed, kind), kind);
				assert.equal(retry.error, q.error);
				assert.notEqual(retry.prompt, q.prompt);
				prompts.add(q.prompt);
			}
			if (kind === "standard") assert.ok(prompts.size >= (s.foundation ? 30 : 5), s.id);
		}
	}
	assert.throws(() => question("unknown", 1, "standard"));
	assert.throws(() => question("ln", NaN, "standard"));
});

test("grade accepts equivalent exact rationals and rejects malformed or close answers", () => {
	const q = question("logs", 1, "standard");
	const half = { ...q, answer: "-1/2" };
	for (const value of ["-1/2", "−１ ／ ２", "2/-4", "-.50", " -0.5000 ", "-½"]) assert.ok(grade(half, value), value);
	for (const value of ["", "1/0", "0/0", "1/2", "NaN", "-0.49999999999999999999", "-1/2+0", "1".repeat(129)]) {
		assert.equal(grade(half, value), false, value);
	}
	assert.ok(grade({ ...q, answer: "0" }, "0.00"));
	assert.equal(grade({ ...q, answer: "0" }, ""), false);
	assert.equal(grade({ ...q, answer: "11/2" }, "1½"), false);
	assert.equal(grade({ ...q, answer: "22" }, "2²"), false);
	assert.ok(similar("logs", 2_147_483_647, "standard") < 2_147_483_647);
});

test("representative prompts and answers reflect math and pointer semantics", () => {
	for (const [id, seed, prompt, answer] of [
		["arithmetic", 1, "1/2 + 1/4", "3/4"],
		["logs", 1, "log_2(8)", "3"],
		["logs", 2, "log_2(1/8)", "-3"],
		["ln", 1, "ln(e^(−2))", "-2"],
		["ln", 3, "ln(e^2 / e^4)", "-2"],
		["pointers", 1, "**q += 2", "4"],
		["probability", 1, "偶数", "1/2"],
		["numpy", 1, "np.array([2, 2])", "6"],
	] as const) {
		const q = question(id, seed, "standard");
		assert.ok(q.prompt.includes(prompt), q.prompt);
		assert.equal(q.answer, answer);
	}
	assert.equal(question("pointers", 1, "transfer").answer, "6");
});
