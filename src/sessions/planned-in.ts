// Which sessions a note was prepped for. Pure: no `obsidian` import. Worked out
// from the sessions' own lists each time, never stored. A list says what the GM
// planned, not what came of it at the table, and the wording has to as well.

/** By the note's path, the numbers of the sessions that list it, lowest first.
 * `pathOf` is where an entry leads, if it leads anywhere. */
export function sessionsListing<S extends { session: number }>(
	sessions: readonly S[],
	entriesOf: (session: S) => readonly string[],
	pathOf: (entry: string, session: S) => string | undefined
): Map<string, number[]> {
	const listing = new Map<string, number[]>();
	for (const session of [...sessions].sort((a, b) => a.session - b.session)) {
		for (const entry of entriesOf(session)) {
			const path = pathOf(entry, session);
			if (path === undefined) continue;
			const numbers = listing.get(path) ?? [];
			if (!numbers.includes(session.session)) numbers.push(session.session);
			listing.set(path, numbers);
		}
	}
	return listing;
}

/** "Prepped for sessions 1–4, 7". `numbers` are in order. */
export function preppedFor(numbers: readonly number[] = []): string | undefined {
	if (numbers.length === 0) return undefined;
	const runs: number[][] = [];
	for (const number of numbers) {
		const run = runs.at(-1);
		if (run?.at(-1) === number - 1) run.push(number);
		else runs.push([number]);
	}
	const parts = runs.flatMap((run) => (run.length > 2 ? [`${run[0]}–${run.at(-1)}`] : run.map(String)));
	return `Prepped for session${numbers.length === 1 ? "" : "s"} ${parts.join(", ")}`;
}
