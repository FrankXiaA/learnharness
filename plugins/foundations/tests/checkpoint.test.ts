import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToString } from "katex";
import { fromMarkdown } from "mdast-util-from-markdown";
import { mathFromMarkdown } from "mdast-util-math";
import { math } from "micromark-extension-math";
import { grade, numericComparison, skills } from "../src/bank.ts";
import { checkpointQuestion, checkpointSkills, type Checkpoint } from "../src/checkpoint.ts";
import { exerciseMath } from "../src/exercise-math.ts";

test("the place check separates one ten-thousandth from one thousandth", () => {
	const q = checkpointQuestion("place", 1);
	assert.equal(q.prompt, "10^(−4) = ?");
	assert.equal(q.answer, "1/10000");
	assert.match(q.explanation, /0\.0001/);
	for (const value of ["0.0001", "1/10000", "10^(-4)", "1e-4", "0.01%"]) assert.ok(grade(q, value), value);
	assert.equal(grade(q, "0.001"), false);
	assert.equal(numericComparison(q.answer, "0.001"), "too-large-10");
	assert.equal(numericComparison(q.answer, "0.00001"), "too-small-10");
	assert.equal(numericComparison(q.answer, "10000"), "reciprocal");
});

test("the first four variants distinguish place value, sign reversal and reciprocals", () => {
	assert.deepEqual(checkpointSkills, { place: "powers", sign: "arithmetic", inverse: "arithmetic" });
	const answers = {
		place: ["0.0001", "0.0003", "-4", "0.0005"],
		sign: ["2", "5", "-5", "3"],
		inverse: ["1.5", "0.5", "2/3", "2"],
	};
	for (const focus of Object.keys(answers) as Checkpoint[]) {
		for (const [index, answer] of answers[focus].entries()) {
			const q = checkpointQuestion(focus, index + 1);
			assert.ok(grade(q, answer), q.prompt);
		}
	}
	assert.equal(grade(checkpointQuestion("sign", 1), "-2"), false);
	assert.equal(grade(checkpointQuestion("inverse", 1), "2/3"), false);
	assert.throws(() => checkpointQuestion("sign", NaN));
	assert.throws(() => checkpointQuestion("inverse", -1));
});

test("checkpoint questions stay reproducible, exactly gradable and renderable through exerciseMath", () => {
	const seen = new Set<string>();
	for (const focus of Object.keys(checkpointSkills) as Checkpoint[]) {
		const skill = skills.find(s => s.id === checkpointSkills[focus])!;
		const prompts = new Set<string>();
		for (const seed of [...Array.from({ length: 48 }, (_, i) => i + 1), 2_147_483_647]) {
			const q = checkpointQuestion(focus, seed);
			prompts.add(q.prompt);
			assert.deepEqual(checkpointQuestion(focus, seed), q);
			assert.ok(q.error && q.hint && q.explanation && !q.choices);
			assert.ok(grade(q, q.answer));
			assert.equal(grade(q, ""), false);
			for (const raw of [q.prompt, q.hint, q.explanation, q.answer]) {
				assert.doesNotMatch(raw, /[$\\]|NaN|undefined/);
				const text = exerciseMath(skill, raw, raw === q.prompt);
				for (const decimal of raw.match(/\d+\.\d+/g) ?? []) assert.ok(text.includes(decimal), text);
				if (seen.has(text)) continue;
				seen.add(text);
				const tree = fromMarkdown(text, { extensions: [math()], mdastExtensions: [mathFromMarkdown()] });
				for (const block of tree.children) {
					for (const part of block.type === "paragraph" ? block.children : [block]) {
						if (part.type === "text") {
							assert.doesNotMatch(part.value, /[$\\^×=]|\d\/\d/, raw);
							continue;
						}
						assert.ok(part.type === "inlineMath" || part.type === "math", raw);
						renderToString(part.value, { displayMode: part.type === "math", strict: "error", throwOnError: true });
					}
				}
			}
		}
		assert.ok(prompts.size >= 24, focus);
	}
	const powers = skills.find(s => s.id === checkpointSkills.place)!;
	assert.ok(exerciseMath(powers, checkpointQuestion("place", 1).prompt, true).includes("10^{-4}"));
	assert.ok(exerciseMath(powers, checkpointQuestion("place", 1).answer).includes("\\frac{1}{10000}"));
});
