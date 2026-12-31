import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToString } from "katex";
import { skills } from "../src/bank.ts";
import { studyFacts } from "../src/facts.ts";
import type { Pattern, Trend } from "../src/memory.ts";
import type { Entry } from "../src/plan.ts";

const trend = (skillId: string, pattern: Pattern, count = 2): Trend => ({ skillId, pattern, count, lastAt: 1 });
const misses = (skillId: string): Entry[] => [1, 2].map(i => ({
  id: skillId + i, skillId, mode: "diagnostic", kind: "standard", seed: i, at: i, version: 1,
  hinted: false, elapsedMs: 1000, correct: false, prompt: "private prompt", input: "private answer",
  work: "private reasoning", explanation: "private explanation", answer: "private key",
}));

test("a repeated error shares one stable card across skills and supersedes their general cards", () => {
  const rows = [...misses("arithmetic"), ...misses("powers"), ...misses("linux")];
  const cards = studyFacts(rows, [trend("powers", "place"), trend("arithmetic", "place"), trend("powers", "concept")]);
  assert.deepEqual(cards.map(c => c.skillId), ["pattern-place", "linux"]);
  assert.deepEqual(cards[0], studyFacts([], [trend("arithmetic", "place", 8)])[0]);
  assert.doesNotMatch(JSON.stringify(cards), /private/);
  assert.deepEqual(studyFacts(rows, []), studyFacts(rows));
});

test("broad trends reuse the original skill receipt and legacy question even without a current streak", () => {
  const original = studyFacts(misses("powers"));
  assert.ok("previousQuestion" in original[0]!);
  assert.deepEqual(studyFacts([], [trend("powers", "concept"), trend("powers", "setup"), trend("powers", "calculation")]), original);
  assert.deepEqual(studyFacts([], [trend("powers", "sign", 1), trend("unknown", "place"), trend("powers", "__proto__" as Pattern)]), []);
});

test("specific cards are distinct, renderable and compatible with the shared library's batch limits", () => {
  const patterns: Pattern[] = ["place", "sign", "inverse", "boundary", "condition"];
  const cards = studyFacts(skills.flatMap(s => misses(s.id)), patterns.map(p => trend("powers", p)));
  assert.equal(cards.length, skills.length - 1 + patterns.length);
  assert.ok(cards.length <= 32);
  assert.equal(new Set(cards.map(c => c.question)).size, cards.length);
  for (const card of cards.slice(0, patterns.length)) {
    assert.match(card.skillId, /^pattern-[a-z]+$/);
    for (const text of [card.question, card.answer]) {
      assert.ok(text.length > 0);
      assert.equal(text.split("$").length % 2, 1);
      for (const [, math] of text.matchAll(/\$([^$]+)\$/g)) renderToString(math!, { strict: "error", throwOnError: true });
    }
  }
});
