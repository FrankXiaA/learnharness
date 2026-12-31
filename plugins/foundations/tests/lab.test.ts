import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { renderLab } from "../src/lab.ts";

function fixture() {
	const { document, Event } = parseHTML("<html><body></body></html>");
	renderLab(document.body);
	const form = document.querySelector("form")!;
	const values = () => Array.from(document.querySelectorAll(".fd-lab-cell strong"), node => node.textContent);
	const advance = () => {
		const event = new Event("submit", { cancelable: true });
		form.dispatchEvent(event);
		assert.equal(event.defaultPrevented, true);
	};
	return { document, form, values, advance };
}

test("the pointer trace stops before the write and requires a prediction", () => {
	const { document, form, values, advance } = fixture();
	const input = form.querySelector("input")!;
	const status = document.querySelector('[role="status"]')!;
	const back = form.querySelector("button")!;
	const reset = form.querySelectorAll("button")[2]!;
	assert.deepEqual(values(), ["—", "—", "—"]);
	assert.ok(back.disabled);
	advance();
	assert.deepEqual(values(), ["—", "—", "10"]);
	advance();
	assert.deepEqual(values(), ["—", "&x", "10"]);
	advance();
	assert.deepEqual(values(), ["&p", "&x", "10"]);
	assert.equal(input.disabled, false);
	for (const invalid of ["", " ", "x", "10.5"]) {
		input.value = invalid;
		advance();
		assert.deepEqual(values(), ["&p", "&x", "10"]);
		assert.match(status.textContent!, /整数/);
	}
	input.value = "10";
	advance();
	assert.deepEqual(values(), ["&p", "&x", "20"]);
	assert.match(status.textContent!, /再沿箭头/);
	back.click();
	assert.deepEqual(values(), ["&p", "&x", "10"]);
	assert.equal(input.value, "");
	input.value = "20";
	advance();
	assert.match(status.textContent!, /预测正确/);
	assert.equal(form.querySelectorAll("button")[1]!.disabled, true);
	reset.click();
	assert.deepEqual(values(), ["—", "—", "—"]);
	assert.equal(input.disabled, true);
	assert.equal(document.querySelector("[aria-current]"), null);
});

test("both local files have inspectable starter code, tests and manual commands", () => {
	const { document } = fixture();
	const tasks = document.querySelectorAll(".fd-lab > details");
	assert.equal(tasks.length, 2);
	const c = tasks[0]!.querySelector("details pre")!.textContent!;
	assert.match(c, /char \*copy_window/);
	assert.match(c, /TODO/);
	assert.match(c, /check\("cache", 2, SIZE_MAX, "che"\)/);
	assert.match(c, /free\(result\)/);
	assert.match(tasks[0]!.textContent!, /-fsanitize=address,undefined .*copy_window\.c/);
	const python = tasks[1]!.querySelector("details pre")!.textContent!;
	assert.match(python, /raise NotImplementedError/);
	assert.match(python, /np\.testing\.assert_allclose/);
	assert.match(python, /for lr in \(0\.3, 1\.0\)/);
	assert.match(tasks[1]!.textContent!, /python3 latency_step\.py/);
	assert.equal(document.querySelectorAll("script,iframe,object,a").length, 0);
});
