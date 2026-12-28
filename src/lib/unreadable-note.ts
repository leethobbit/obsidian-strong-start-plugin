// The note a panel has to show but can't read right now: a sync or a virus
// scanner can hold one for a moment. The panel asks its rebuild queue to try
// again later, and goes on until it works; the GM is told once.

import { Notice } from "obsidian";

export class UnreadableNote {
	private path: string | null = null;

	is(path: string): boolean {
		return this.path === path;
	}

	/** `what` as in "Couldn't read the campaign's note". */
	report(path: string, what: string, error: unknown): void {
		if (this.path === path) return;
		this.path = path;
		console.error(`Strong Start: couldn't read ${path}`, error);
		new Notice(`Couldn't read ${what}. Trying again every few seconds.`);
	}

	clear(): void {
		this.path = null;
	}
}
