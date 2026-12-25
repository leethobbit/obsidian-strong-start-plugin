import type { App, TFile } from "obsidian";
import { replaceBody } from "./body-split";
import { findNote } from "./find-note";
import { replaceSection, sectionContent } from "./sections";
import { beginSelfWrite } from "./self-write";

/**
 * The one way to change a managed section of an existing note. `mutate` gets
 * the section as it is on disk at write time — never a panel's cached copy —
 * and returns the new content, or null to leave the note alone. The write is
 * self-write marked, so the calling panel can tell its own echo from an
 * outside edit, and skipped when nothing changed.
 *
 * Returns the whole note as it now stands, for the caller to refresh its cache
 * from. Failures propagate, a note that is gone included: wrap the call in
 * `tryFileOp` at the UI entry point.
 */
export async function updateNoteSection(
	app: App,
	path: string,
	heading: string,
	mutate: (current: string) => string | null
): Promise<string> {
	const file = findNote(app, path);
	if (!file) throw new Error(`Note not found: ${path}`);

	const done = beginSelfWrite(file.path);
	try {
		return await app.vault.process(file, (body) => {
			const current = sectionContent(body, heading);
			const next = mutate(current);
			return next === null || next === current ? body : replaceSection(body, heading, next);
		});
	} finally {
		done();
	}
}

/** Replace everything below the frontmatter: the full-note editors' save. */
export async function writeNoteBody(app: App, file: TFile, body: string): Promise<void> {
	await app.vault.process(file, (raw) => replaceBody(raw, body));
}
