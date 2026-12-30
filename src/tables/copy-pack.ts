import type { App } from "obsidian";
import { createLazyNote } from "../lib/frontmatter";
import { canLinkByPath } from "../lib/note-link";
import { asWritten, ensureFolder, parentPath, whatIsAt } from "../lib/new-note";
import { ownPacksFolder, type LazyCampaignPluginSettings } from "../settings/settings";
import { pathInPack, type BuiltInPack } from "./built-in-packs";
import { writePackFm } from "./pack-schema";
import { builtInEntry } from "./packs";

// Makes ordinary notes of a built-in pack, for a GM who wants to change it.

interface NewNote {
	path: string;
	/** `lazyCampaign` of the note. */
	fm: Record<string, unknown>;
	body: string;
}

/** What copying a pack is going to put in the vault. */
export interface PackCopy {
	folder: string;
	/** Path of the pack's own note, the first of `notes`. */
	pack: string;
	notes: readonly NewNote[];
}

/** An empty folder isn't: a copy that failed can have left it. */
export function isTaken(app: App, folder: string): boolean {
	return whatIsAt(app, folder) !== null && app.vault.getFolderByPath(folder)?.children.length !== 0;
}

/** Always into a folder of its own: "Draw Steel 2" if "Draw Steel" is taken. Also
 * if another note is called that and links can't have the folder's path in them:
 * a campaign's link to the copy could lead to the other one. */
export function planCopy(app: App, settings: Pick<LazyCampaignPluginSettings, "campaignRoot">, pack: BuiltInPack): PackCopy {
	const parent = asWritten(app, ownPacksFolder(settings));
	const others = canLinkByPath(parent) ? [] : app.vault.getMarkdownFiles().map(({ basename }) => basename.toLowerCase());
	let name = pack.name;
	for (let n = 2; isTaken(app, `${parent}/${name}`) || others.includes(name.toLowerCase()); n++) name = `${pack.name} ${n}`;
	const folder = `${parent}/${name}`;
	const { about, licence, says } = pack;
	const packNote: NewNote = {
		path: `${folder}/${name}.md`,
		fm: writePackFm({ ...says, copyOf: builtInEntry(pack.id) }),
		body: `${about}\n\n${licence.notice}\n\n[${licence.title}](${licence.url})\n`,
	};
	const inPack = pack.notes.map((note): NewNote => ({ path: `${folder}/${pathInPack(note)}`, fm: { ...note.fm }, body: note.body }));
	return { folder, pack: packNote.path, notes: [packNote, ...inPack] };
}

/**
 * Make the notes of `copy`, and add the path of each to `made`. Those that are in
 * it are left out, so that it can be tried again if some couldn't be made. A note
 * that someone else put there is no part of the copy. The pack's own note comes
 * first, and without it none of the others are made: they would be the GM's own,
 * and show in every campaign.
 */
export async function writeCopy(app: App, copy: PackCopy, made: Set<string>): Promise<void> {
	for (const { path, fm, body } of copy.notes) {
		if (made.has(path)) continue;
		if (path !== copy.pack && !(made.has(copy.pack) && app.vault.getFileByPath(copy.pack))) return;
		try {
			await ensureFolder(app, parentPath(path));
			await createLazyNote(app, path, fm, body);
			made.add(path);
		} catch (error) {
			console.error(`Strong Start: couldn't make ${path}`, error);
		}
	}
}
