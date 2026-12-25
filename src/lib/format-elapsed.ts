// Pure — no `obsidian` import. The text of run mode's session clock, and the
// timestamps of its log entries.

/**
 * `m:ss` under an hour, `2h 52m` from the first full hour on: "2:52" could be
 * either. Negative and non-finite input counts as zero.
 */
export function formatElapsed(ms: number): string {
	const totalSeconds = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
	const hours = Math.floor(totalSeconds / 3600);
	const minutes = Math.floor((totalSeconds % 3600) / 60);
	const seconds = totalSeconds % 60;

	if (hours > 0) return `${hours}h ${minutes}m`;
	return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/** `HH:MM` (24-hour, zero-padded) for the log bar's `- HH:MM <text>` bullets. */
export function formatClockTime(date: Date): string {
	const hours = String(date.getHours()).padStart(2, "0");
	const minutes = String(date.getMinutes()).padStart(2, "0");
	return `${hours}:${minutes}`;
}
