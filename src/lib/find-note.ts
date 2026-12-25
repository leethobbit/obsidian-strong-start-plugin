// Editors save to the note they were drawn from, by path, up to a second after
// the last keystroke. If that note is renamed in between, the path leads
// nowhere and the text would be dropped, so the plugin remembers where notes
// went (`main.ts` feeds this from the vault's rename event).

import type { App, TFile } from "obsidian";

const movedTo = new Map<string, string>();

export function noteRenamed(from: string, to: string): void {
	// `to` is where a note is now, so nothing leads on from there: no loops.
	movedTo.delete(to);
	movedTo.set(from, to);
}

function lastKnownPath(path: string): string {
	let current = path;
	for (let next = movedTo.get(current); next !== undefined; next = movedTo.get(current)) current = next;
	return current;
}

/** The note at `path`, or wherever it has been renamed to since. */
export function findNote(app: App, path: string): TFile | null {
	return app.vault.getFileByPath(path) ?? app.vault.getFileByPath(lastKnownPath(path));
}

/** The path of `findNote`; `path` itself when there is no such note. */
export function currentPath(app: App, path: string): string {
	return findNote(app, path)?.path ?? path;
}

/** True if both paths lead to one note, whichever name each has for it. */
export function isSameNote(app: App, a: string, b: string): boolean {
	return currentPath(app, a) === currentPath(app, b);
}
