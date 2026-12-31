import type { App, TFile } from "obsidian";
import { isWikilink, linkTargets } from "../sessions/link-list";
import { builtInEntryAt, isBuiltIn } from "../tables/packs";
import { findNote } from "./find-note";

/** What `noteLink` writes for a note in the vault's root that shares its name:
 * its path, though it looks like a name. */
const ROOT_PATH_LINK = /^\[\[([^\]|]+)\|\1\]\]$/;

/** Can't be part of a link, but folders may have them in their names. */
const BREAKS_LINKS = /[#^|[\]]/;

/** If not, a link to this note has only its name to go by. */
export function canLinkByPath(path: string): boolean {
	return !BREAKS_LINKS.test(path);
}

/**
 * A wikilink to `note` that leads there from anywhere: by name, or by path if
 * another note is called the same. `alsoNamed` is the name of a note that is
 * about to be created, `shownAs` what the link says if not the file's name.
 * (Obsidian's own `fileToLinktext` follows the "New link format" setting, and its
 * relative links break when a note moves.)
 */
export function noteLink(app: App, note: TFile, alsoNamed = "", shownAs = note.basename): string {
	const name = note.basename.toLowerCase();
	const isShared =
		alsoNamed.toLowerCase() === name ||
		app.vault.getMarkdownFiles().some((other) => other.path !== note.path && other.basename.toLowerCase() === name);
	const isRootPath = isShared && !note.path.includes("/"); // see ROOT_PATH_LINK
	const text = isRootPath || BREAKS_LINKS.test(shownAs) ? note.basename : shownAs;
	if (isShared && canLinkByPath(note.path)) return `[[${note.path.replace(/\.md$/, "")}|${text}]]`;
	return text === note.basename ? `[[${text}]]` : `[[${note.basename}|${text}]]`;
}

/** Always by path: with the name alone, a second pack of that name, put into the
 * vault later, could take this one's place without a word. */
export function packLink(app: App, pack: TFile): string {
	return noteLink(app, pack, pack.basename);
}

/** What a campaign's `packs` says for the pack at `path`: a link, or the id of one
 * that is in the plugin's code. Null if its note is gone. */
export function packEntry(app: App, path: string): string | null {
	if (isBuiltIn(path)) return builtInEntryAt(path);
	const note = findNote(app, path);
	return note && packLink(app, note);
}

/**
 * The note that a wikilink in the note at `sourcePath` leads to. If only the
 * name says which, one of `own` comes first: the notes of the same campaign.
 * Obsidian goes by the shortest path, which can be another campaign's.
 */
export function resolveLink(
	app: App,
	link: string,
	sourcePath: string,
	own: ReadonlyArray<{ name: string; path: string }> = []
): TFile | null {
	const isPath = ROOT_PATH_LINK.test(link.trim());
	for (const target of linkTargets(link)) {
		const note = app.metadataCache.getFirstLinkpathDest(target, sourcePath);
		if (isPath && note && !note.path.includes("/")) return note;
		if (note && own.some(({ path }) => path === note.path)) return note;
		const name = target.toLowerCase();
		const mine = own.find((candidate) => candidate.name.toLowerCase() === name);
		const dest = (mine && app.vault.getFileByPath(mine.path)) ?? note;
		if (dest) return dest;
	}
	return null;
}

/** The note that an entry in the lists of the session at `sessionPath` is about:
 * where its link leads, or the only one of `own` with that name. */
export function entryPath(
	app: App,
	entry: string,
	sessionPath: string,
	own: ReadonlyArray<{ name: string; path: string }>
): string | undefined {
	if (isWikilink(entry)) return resolveLink(app, entry, sessionPath, own)?.path;
	const name = entry.trim().toLowerCase();
	const named = own.filter((note) => note.name.toLowerCase() === name);
	return named.length === 1 ? named[0].path : undefined;
}

/** The link that puts a note in `campaign` (SCHEMA.md: "Wikilinks are join keys"). */
export function campaignLink(app: App, campaign: { path: string; name: string }, alsoNamed?: string): string {
	const note = findNote(app, campaign.path);
	return note ? noteLink(app, note, alsoNamed) : `[[${campaign.name}]]`;
}
