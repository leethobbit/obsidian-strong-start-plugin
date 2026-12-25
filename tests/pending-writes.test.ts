import { describe, expect, it } from "vitest";
import { PendingWrites } from "../src/lib/pending-writes";

/** A note on "disk" whose saves take a few ticks, and an editor that types into it. */
function harness() {
	const writes = new PendingWrites();
	const disk = { text: "old" };
	let typed: string | null = null;
	const tick = async (times: number) => {
		for (let i = 0; i < times; i++) await Promise.resolve();
	};
	writes.add({
		cancel: () => (typed = null),
		run: () => {
			if (typed === null) return;
			const value = typed;
			typed = null;
			void writes.track(tick(5).then(() => void (disk.text = value)));
		},
	});
	const read = async () => {
		const value = disk.text;
		await tick(3);
		return value;
	};
	return { writes, disk, type: (text: string) => (typed = text), read, tick };
}

describe("PendingWrites", () => {
	it("saves what was typed before reading, so a rebuild never shows the older text", async () => {
		const { writes, type, read } = harness();
		type("new");
		expect(await writes.readSettled(read)).toBe("new");
	});

	it("waits for a save that is already on its way", async () => {
		const { writes, type, read, tick } = harness();
		type("new");
		writes.flush();
		await tick(1);
		expect(writes.busy).toBe(true);
		expect(await writes.readSettled(read)).toBe("new");
		expect(writes.busy).toBe(false);
	});

	it("reads again when something was typed during the read", async () => {
		const { writes, type, read } = harness();
		type("first");
		let reads = 0;
		const value = await writes.readSettled(async () => {
			reads++;
			const text = await read();
			if (reads === 1) type("second");
			return text;
		});
		expect(value).toBe("second");
		expect(reads).toBe(2);
	});

	it("still reads after a save fails", async () => {
		const { writes, read } = harness();
		void writes.track(Promise.reject(new Error("disk full"))).catch(() => {});
		expect(await writes.readSettled(read)).toBe("old");
	});

	it("release() saves and then forgets the editors it was given", () => {
		const writes = new PendingWrites();
		let runs = 0;
		writes.add({ cancel: () => {}, run: () => void runs++ });
		writes.release();
		writes.flush();
		expect(runs).toBe(1);
	});
});
