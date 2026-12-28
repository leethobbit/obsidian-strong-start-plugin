// Pure — no `obsidian` import. Run mode's session clock: how long a session has
// been played. It starts when the GM taps it or first does something at the
// table, never because Run was opened, and it can be paused. What it needs to
// go on after a restart is kept in `data.json` (`ui.runClocks`): a stopwatch,
// not something the note says about the session.

export interface RunClock {
	/** The session note. */
	path: string;
	/** Counted before `since`. */
	ms: number;
	/** Running from this moment. Absent = stopped. */
	since?: number;
	/** The last time the GM touched Run while it was running, or paused or reset
	 * it. Of two devices' clocks for one session, the later one holds. */
	seen: number;
	/** Paused by hand, so only a tap starts it again. */
	held?: boolean;
}

/** Nobody plays this long without touching Run once. A clock left running by
 * then was forgotten (Obsidian left open, the PC asleep, the session never
 * ended), and stops at the last touch. */
const FORGOTTEN_MS = 6 * 60 * 60_000;
const SAVE_TOUCH_EVERY_MS = 60_000;
/** Older ones are dropped, so `data.json` doesn't collect one per session. */
const KEEP = 10;

export class RunClocks {
	private touchSavedAt = 0;

	constructor(
		private clocks: readonly RunClock[],
		private readonly save: (clocks: readonly RunClock[]) => void,
		private readonly now: () => number = () => Date.now()
	) {}

	/** Milliseconds played. */
	time(path: string): number {
		const clock = this.find(path);
		return clock ? timeOf(clock, this.now()) : 0;
	}

	running(path: string): boolean {
		const clock = this.find(path);
		return clock !== undefined && isRunning(clock, this.now());
	}

	toggle(path: string): void {
		if (this.running(path)) this.pause(path);
		else this.start(path);
	}

	pause(path: string): void {
		const clock = this.find(path);
		if (clock) this.replace(path, { ...stopped(clock, this.now()), seen: this.now(), held: true });
	}

	/** Something happened at the table. Starts the clock, unless the GM paused it. */
	act(path: string): void {
		if (!this.running(path) && !this.find(path)?.held) this.start(path);
	}

	/** The GM is still there. */
	touch(path: string): void {
		const clock = this.find(path);
		if (clock?.since === undefined) return;
		const now = this.now();
		if (!isRunning(clock, now)) {
			this.replace(path, stopped(clock, now));
			return;
		}
		this.clocks = this.clocks.map((c) => (c.path === path ? { ...c, seen: now } : c));
		if (now - this.touchSavedAt < SAVE_TOUCH_EVERY_MS) return;
		this.touchSavedAt = now;
		this.save(this.clocks);
	}

	/** Back to 0:00. Also for a new note at a path an old one had. The clock
	 * stays, at nothing, or another device's copy of it would come back. */
	reset(path: string): void {
		if (this.find(path)) this.replace(path, { path, ms: 0, seen: this.now() });
	}

	/** The same for all notes of a campaign just made. */
	resetIn(folder: string): void {
		for (const { path } of this.clocks) if (path.startsWith(`${folder}/`)) this.reset(path);
	}

	renamed(from: string, to: string): void {
		if (this.find(to)) this.replace(to, null); // of a note that is gone
		const clock = this.find(from);
		if (clock) this.replace(from, { ...clock, path: to });
	}

	/** `data.json` was changed by a sync: both devices' clocks, for each session
	 * the one used last. One that only this device has may never have reached the
	 * other. Returns what holds from now on, unsaved: two devices saving after
	 * each other's saves would go on forever. */
	adopt(synced: readonly RunClock[]): readonly RunClock[] {
		const byPath = new Map(synced.map((clock) => [clock.path, clock]));
		for (const ours of this.clocks) {
			if (ours.seen >= (byPath.get(ours.path)?.seen ?? 0)) byPath.set(ours.path, ours);
		}
		const latest = [...byPath.values()].sort((a, b) => b.seen - a.seen).slice(0, KEEP);
		const now = this.now();
		const running = latest.find((clock) => isRunning(clock, now));
		this.clocks = latest.map((clock) => (clock.since === undefined || clock === running ? clock : stopped(clock, clock.seen)));
		return this.clocks;
	}

	/** One table, one clock: starting this one stops any other. */
	private start(path: string): void {
		const now = this.now();
		const others = this.clocks.filter((c) => c.path !== path).map((c) => (c.since === undefined ? c : stopped(c, now)));
		this.clocks = [{ path, ms: this.time(path), since: now, seen: now }, ...others].slice(0, KEEP);
		this.save(this.clocks);
	}

	private find(path: string): RunClock | undefined {
		return this.clocks.find((c) => c.path === path);
	}

	private replace(path: string, next: RunClock | null): void {
		this.clocks = this.clocks.flatMap((c) => (c.path !== path ? [c] : next ? [next] : []));
		this.save(this.clocks);
	}
}

function isRunning(clock: RunClock, now: number): boolean {
	return clock.since !== undefined && now - clock.seen <= FORGOTTEN_MS;
}

function timeOf(clock: RunClock, now: number): number {
	if (clock.since === undefined) return clock.ms;
	const until = isRunning(clock, now) ? now : clock.seen;
	return clock.ms + Math.max(0, until - clock.since);
}

function stopped(clock: RunClock, now: number): RunClock {
	return { path: clock.path, ms: timeOf(clock, now), seen: clock.seen };
}

/** What `data.json` says, minus anything that isn't a clock. */
export function readRunClocks(raw: unknown): RunClock[] {
	if (!Array.isArray(raw)) return [];
	return raw.flatMap((item: unknown): RunClock[] => {
		if (typeof item !== "object" || item === null) return [];
		const { path, ms, since, seen, held } = item as Record<string, unknown>;
		if (typeof path !== "string" || !isTime(ms)) return [];
		const clock: RunClock = { path, ms, seen: isTime(seen) ? seen : isTime(since) ? since : 0 };
		if (isTime(since)) clock.since = since;
		if (held === true) clock.held = true;
		return [clock];
	});
}

function isTime(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value) && value >= 0;
}
