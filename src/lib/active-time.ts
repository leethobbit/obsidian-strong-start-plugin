// Pure — no `obsidian` import. Counts time spent at something, from a regular
// tick: only while the GM is at it, and never the hours the computer slept
// between two ticks.

/** How long after the last key press, click or scroll still counts: long
 * enough to think, or to read a paragraph. */
const IDLE_MS = 3 * 60_000;

export class ActiveTime {
	private lastTick: number | null = null;
	private lastInput: number | null = null;

	/** `tickMs`: how often `tick` is called. */
	constructor(private readonly tickMs: number) {}

	input(now: number): void {
		this.lastInput = now;
	}

	/** Milliseconds to add for the time since the last tick. */
	tick(now: number, present: boolean): number {
		const since = this.lastTick === null ? 0 : now - this.lastTick;
		this.lastTick = now;
		if (!present || this.lastInput === null || now - this.lastInput > IDLE_MS) return 0;
		// Late ticks are normal, so allow a second one's worth.
		return Math.min(Math.max(0, since), 2 * this.tickMs);
	}
}
