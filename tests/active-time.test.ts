import { describe, expect, it } from "vitest";
import { ActiveTime } from "../src/lib/active-time";

const TICK = 5000;
const MIN = 60_000;

/** Ticks for `ms`, with an input every `inputEvery` ms (0 = none). */
function work(time: ActiveTime, from: number, ms: number, inputEvery: number, present = true): { now: number; spent: number } {
	let spent = 0;
	let now = from;
	for (let passed = TICK; passed <= ms; passed += TICK) {
		now = from + passed;
		if (inputEvery > 0 && passed % inputEvery === 0) time.input(now);
		spent += time.tick(now, present);
	}
	return { now, spent };
}

describe("ActiveTime", () => {
	it("counts while the GM is typing or clicking", () => {
		const time = new ActiveTime(TICK);
		time.input(0);
		time.tick(0, true);
		expect(work(time, 0, 10 * MIN, 30_000).spent).toBe(10 * MIN);
	});

	it("counts nothing before the first input", () => {
		const time = new ActiveTime(TICK);
		expect(work(time, 0, 10 * MIN, 0).spent).toBe(0);
	});

	it("allows for a pause to think, then stops", () => {
		const time = new ActiveTime(TICK);
		time.input(0);
		time.tick(0, true);
		expect(work(time, 0, 60 * MIN, 0).spent).toBe(3 * MIN);
	});

	it("doesn't count the hours the computer slept", () => {
		const time = new ActiveTime(TICK);
		time.input(0);
		time.tick(0, true);
		const slept = 9117 * MIN;
		time.input(slept); // the key that woke it
		expect(time.tick(slept, true)).toBeLessThanOrEqual(2 * TICK);
	});

	it("doesn't count time spent elsewhere, or all of it on coming back", () => {
		const time = new ActiveTime(TICK);
		time.input(0);
		time.tick(0, true);
		const away = work(time, 0, 2 * MIN, 30_000, false);
		expect(away.spent).toBe(0);
		expect(time.tick(away.now + TICK, true)).toBe(TICK);
	});
});
