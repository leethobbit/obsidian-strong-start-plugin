import type { App, TFile } from "obsidian";
import { linkTargets } from "../sessions/link-list";
import { findNote } from "./find-note";

/** Can't be part of a link, but folders may have them in their names. */
const BREAKS_LINKS = /[#^|[\]]/;

/**
 * A wikilink to `note` that leads there from anywhere: by name, or by path if
 * another note is called the same. `alsoNamed` is the name of a note that is
 * about to be created. (Obsidian's own `fileToLinktext` follows the "New link
 * format" setting, and its relative links break when a note moves.)
 */
export function noteLink(app: App, note: TFile, alsoNamed = ""): string {
	const name = note.basename.toLowerCase();
	const isShared =
		alsoNamed.toLowerCase() === name ||
		app.vault.getMarkdownFiles().some((other) => other.path !== note.path && other.basename.toLowerCase() === name);
	const target = note.path.replace(/\.md$/, "");
	return isShared && !BREAKS_LINKS.test(target) ? `[[${target}|${note.basename}]]` : `[[${note.basename}]]`;
}

/** The note that a wikilink in the note at `sourcePath` leads to. */
export function resolveLink(app: App, link: string, sourcePath: string): TFile | null {
	for (const target of linkTargets(link)) {
		const note = app.metadataCache.getFirstLinkpathDest(target, sourcePath);
		if (note) return note;
	}
	return null;
}

/** The link that puts a note in `campaign` (SCHEMA.md: "Wikilinks are join keys"). */
export function campaignLink(app: App, campaign: { path: string; name: string }, alsoNamed?: string): string {
	const note = findNote(app, campaign.path);
	return note ? noteLink(app, note, alsoNamed) : `[[${campaign.name}]]`;
}
