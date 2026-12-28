import { describe, expect, it } from "vitest";
import { readRunClocks, RunClocks, type RunClock } from "../src/lib/run-clock";

const MIN = 60_000;
const HOUR = 60 * MIN;
const A = "Sessions/Session 1.md";
const B = "Sessions/Session 2.md";

/** Clocks on a wall clock the test moves, and what `data.json` would hold. */
function table(): { clocks: RunClocks; saved: () => RunClock[]; saves: () => number; pass: (ms: number) => void; now: () => number; restart: () => RunClocks } {
	let now = 1_800_000_000_000;
	let disk = "[]";
	let saves = 0;
	const open = (): RunClocks =>
		new RunClocks(
			readRunClocks(JSON.parse(disk)),
			(clocks) => {
				disk = JSON.stringify(clocks);
				saves++;
			},
			() => now
		);
	return {
		clocks: open(),
		saved: () => JSON.parse(disk) as RunClock[],
		saves: () => saves,
		pass: (ms) => void (now += ms),
		now: () => now,
		restart: open,
	};
}

describe("run clock", () => {
	it("doesn't start by itself", () => {
		const { clocks, pass, saved } = table();
		clocks.touch(A);
		pass(HOUR);
		expect(clocks.time(A)).toBe(0);
		expect(clocks.running(A)).toBe(false);
		expect(saved()).toEqual([]);
	});

	it("starts, pauses and goes on with a tap", () => {
		const { clocks, pass } = table();
		clocks.toggle(A);
		pass(10 * MIN);
		clocks.toggle(A);
		pass(30 * MIN);
		expect(clocks.time(A)).toBe(10 * MIN);
		clocks.toggle(A);
		pass(5 * MIN);
		expect(clocks.time(A)).toBe(15 * MIN);
		expect(clocks.running(A)).toBe(true);
	});

	it("starts with the first thing done, and later ones don't restart it", () => {
		const { clocks, pass } = table();
		clocks.act(A);
		pass(10 * MIN);
		clocks.act(A);
		pass(MIN);
		expect(clocks.time(A)).toBe(11 * MIN);
	});

	it("stays paused when something is done during the break", () => {
		const { clocks, pass } = table();
		clocks.act(A);
		pass(10 * MIN);
		clocks.toggle(A);
		clocks.act(A);
		pass(10 * MIN);
		expect(clocks.time(A)).toBe(10 * MIN);
		expect(clocks.running(A)).toBe(false);
	});

	it("goes on across a restart", () => {
		const { clocks, pass, restart } = table();
		clocks.act(A);
		pass(40 * MIN);
		clocks.touch(A);
		pass(5 * MIN);
		const again = restart();
		pass(15 * MIN);
		expect(again.running(A)).toBe(true);
		expect(again.time(A)).toBe(HOUR);
	});

	it("keeps a pause across a restart", () => {
		const { clocks, pass, restart } = table();
		clocks.act(A);
		pass(40 * MIN);
		clocks.pause(A);
		pass(2 * HOUR);
		const again = restart();
		again.act(A);
		expect(again.time(A)).toBe(40 * MIN);
		expect(again.running(A)).toBe(false);
	});

	it("a forgotten one stops at the last touch, and doesn't count the night", () => {
		const { clocks, pass, restart } = table();
		clocks.act(A);
		pass(2 * HOUR + 52 * MIN);
		clocks.touch(A);
		pass(20 * HOUR);
		for (const c of [clocks, restart()]) {
			expect(c.running(A)).toBe(false);
			expect(c.time(A)).toBe(2 * HOUR + 52 * MIN);
		}
		// The next evening: the touch comes first, then what it does.
		clocks.touch(A);
		clocks.act(A);
		pass(8 * MIN);
		expect(clocks.running(A)).toBe(true);
		expect(clocks.time(A)).toBe(3 * HOUR);
	});

	it("hours without a touch still count while someone is there", () => {
		const { clocks, pass } = table();
		clocks.toggle(A);
		pass(5 * HOUR);
		expect(clocks.time(A)).toBe(5 * HOUR);
		clocks.touch(A);
		pass(5 * HOUR);
		expect(clocks.time(A)).toBe(10 * HOUR);
	});

	it("only one runs at a time", () => {
		const { clocks, pass } = table();
		clocks.toggle(A);
		pass(10 * MIN);
		clocks.act(B);
		pass(20 * MIN);
		expect([clocks.time(A), clocks.time(B)]).toEqual([10 * MIN, 20 * MIN]);
		expect(clocks.running(A)).toBe(false);
	});

	it("follows a renamed note, also onto the path of an old one", () => {
		const { clocks, pass, saved } = table();
		clocks.toggle(B);
		pass(MIN);
		clocks.toggle(A);
		pass(10 * MIN);
		clocks.renamed(A, B);
		pass(MIN);
		expect([clocks.time(A), clocks.time(B)]).toEqual([0, 11 * MIN]);
		expect(clocks.running(B)).toBe(true);
		expect(saved().map((c) => c.path)).toEqual([B]);
	});

	it("a renamed note without a clock doesn't take over an old one's", () => {
		const { clocks, pass } = table();
		clocks.toggle(B);
		pass(20 * MIN);
		clocks.pause(B);
		clocks.renamed(A, B);
		expect(clocks.time(B)).toBe(0);
		clocks.act(B);
		expect(clocks.running(B)).toBe(true);
	});

	it("forgets a whole campaign folder, and only that one", () => {
		const { clocks, pass, saved } = table();
		for (const path of ["C/Mill/Sessions/Session 1.md", "C/Mill/Sessions/Session 2.md", "C/Mill 2/Session 1.md", "D/C/Mill/x.md"]) {
			clocks.toggle(path);
			pass(MIN);
		}
		clocks.resetIn("C/Mill");
		expect(saved().flatMap((c) => (clocks.time(c.path) > 0 ? [c.path] : []))).toEqual(["D/C/Mill/x.md", "C/Mill 2/Session 1.md"]);
	});

	it("resets", () => {
		const { clocks, pass, restart } = table();
		clocks.toggle(A);
		pass(MIN);
		clocks.reset(A);
		pass(MIN);
		for (const each of [clocks, restart()]) expect([each.time(A), each.running(A)]).toEqual([0, false]);
		clocks.act(A);
		pass(MIN);
		expect(clocks.time(A)).toBe(MIN);
	});

	it("saves touches once a minute at most", () => {
		const { clocks, pass, saves } = table();
		clocks.toggle(A);
		const before = saves();
		for (let i = 0; i < 600; i++) {
			pass(500);
			clocks.touch(A);
		}
		expect(saves() - before).toBeLessThanOrEqual(6);
	});

	it("keeps the ten latest", () => {
		const { clocks, saved } = table();
		for (let i = 1; i <= 12; i++) clocks.toggle(`S${i}.md`);
		expect(saved().map((c) => c.path)).toEqual(["S12", "S11", "S10", "S9", "S8", "S7", "S6", "S5", "S4", "S3"].map((n) => `${n}.md`));
	});

	it("never runs backwards when the computer's clock is set back", () => {
		const { clocks, pass } = table();
		clocks.toggle(A);
		pass(-HOUR);
		expect(clocks.time(A)).toBe(0);
		clocks.toggle(A);
		expect(clocks.time(A)).toBe(0);
	});
});

describe("data.json changed by a sync", () => {
	const clock = (path: string, seen: number, more: Partial<RunClock> = {}): RunClock => ({ path, ms: seen, seen, ...more });
	const merge = (ours: RunClock[], theirs: RunClock[]): readonly RunClock[] => new RunClocks(ours, () => undefined, () => 40).adopt(theirs);

	it("takes over the other device's clocks", () => {
		expect(merge([clock(A, 10)], [clock(A, 20), clock(B, 15)])).toEqual([clock(A, 20), clock(B, 15)]);
	});

	it("keeps one that was used here since", () => {
		const running = clock(A, 30, { since: 25 });
		expect(merge([running], [clock(A, 20), clock(B, 15)])).toEqual([running, clock(B, 15)]);
		expect(merge([running], [clock(B, 15)])).toEqual([running, clock(B, 15)]);
	});

	it("keeps one the other device never got, even if that was used later", () => {
		expect(merge([clock(A, 10)], [clock(B, 15)])).toEqual([clock(B, 15), clock(A, 10)]);
	});

	it("doesn't bring back one that was reset, here or there", () => {
		const { clocks, pass } = table();
		clocks.toggle(A);
		pass(10 * MIN);
		const before = clocks.adopt([]);
		pass(MIN);
		clocks.reset(A);
		const after = clocks.adopt([]);
		clocks.adopt(before);
		expect(clocks.time(A)).toBe(0);
		expect(merge([...before], [...after]).find(({ path }) => path === A)?.ms).toBe(0);
	});

	it("takes over a pause", () => {
		const { clocks, pass } = table();
		clocks.toggle(A);
		pass(10 * MIN);
		const running = clocks.adopt([]);
		clocks.pause(A);
		clocks.adopt(running);
		expect(clocks.running(A)).toBe(false);
	});

	it("lets only the one used last run, and stops the other when it was last used", () => {
		const { clocks, pass, now } = table();
		clocks.toggle(A);
		pass(10 * MIN);
		clocks.touch(A);
		pass(5 * MIN);
		clocks.adopt([{ path: B, ms: 0, since: now() - MIN, seen: now() }]);
		expect([clocks.running(A), clocks.running(B)]).toEqual([false, true]);
		expect([clocks.time(A), clocks.time(B)]).toEqual([10 * MIN, MIN]);
	});

	it("moves with its note onto the path of one that was reset", () => {
		const { clocks, pass } = table();
		clocks.toggle(A);
		clocks.reset(A);
		clocks.toggle(B);
		pass(10 * MIN);
		clocks.renamed(B, A);
		expect(clocks.time(A)).toBe(10 * MIN);
		expect(clocks.adopt([])).toHaveLength(1);
	});

	it("counts on from what it took over", () => {
		const { clocks, pass } = table();
		clocks.toggle(A);
		pass(10 * MIN);
		clocks.adopt(readRunClocks([]));
		expect(clocks.time(A)).toBe(10 * MIN);
	});
});

describe("readRunClocks", () => {
	it("skips what isn't a clock", () => {
		const good = { path: A, ms: 5, seen: 7 };
		expect(readRunClocks([null, 3, "x", {}, { path: A }, { path: 1, ms: 1 }, { path: B, ms: -1 }, { path: B, ms: "5" }, good])).toEqual([good]);
		for (const raw of [undefined, null, {}, "[]", 4]) expect(readRunClocks(raw)).toEqual([]);
	});

	it("reads a running one that lost its last touch as touched when it started", () => {
		expect(readRunClocks([{ path: A, ms: 0, since: 100, held: "yes" }])).toEqual([{ path: A, ms: 0, since: 100, seen: 100 }]);
	});
});
