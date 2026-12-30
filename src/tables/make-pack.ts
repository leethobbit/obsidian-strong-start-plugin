import type { App, TFile } from "obsidian";
import { CORE_TABLES } from "../content";
import { stripFrontmatter } from "../lib/body-split";
import { createLazyNote, noteTypeOf, patchLazyFrontmatter } from "../lib/frontmatter";
import { freeNotePath, whatIsAt } from "../lib/new-note";
import { asciiSlug, slugify, toSafeFilename } from "../lib/slug";
import { PACK_CODEC } from "./pack-schema";
import { packOf } from "./packs";
import { tableInBody, type BodyTable } from "./parse-user-table";
import { TABLE_CODEC } from "./table-schema";

// Turns a folder of ordinary notes into a pack (SCHEMA.md "Pack"): a pack note,
// and `type: table` in the notes that the GM picks.

const READERS = 20;
/** A note that is still in the cloud can take forever. */
const READ_MS = 10_000;

export interface PackCandidate extends BodyTable {
	path: string;
	name: string;
	/** The name of the built-in table it would replace. */
	replaces?: string;
}

export interface FolderScan {
	/** The pack that the folder is in already, by the path of its note. */
	pack: string | undefined;
	/** The notes that could become tables, by path. */
	candidates: PackCandidate[];
	/** How many notes in the folder are tables already, generators or reference
	 * cards. */
	tables: number;
	generators: number;
	cards: number;
	/** Names of the notes that couldn't be read. */
	unreadable: string[];
}

/** What is in `folder` and below, without the packs in there: they stand on
 * their own. `packs`: the paths of all pack notes. */
export async function scanFolder(app: App, packs: readonly string[], folder: string): Promise<FolderScan> {
	const pack = packOf(packs, `${folder}/`);
	const notes = app.vault
		.getMarkdownFiles()
		.filter(({ path }) => path.startsWith(`${folder}/`) && packOf(packs, path) === pack)
		.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
	const plain = notes.filter((note) => noteTypeOf(app, note) === undefined);
	const texts = await readAll(app, plain);

	const candidates = plain.flatMap((note, i): PackCandidate[] => {
		const text = texts[i];
		const table = text === null ? null : tableInBody(stripFrontmatter(text));
		return table ? [{ ...table, path: note.path, name: note.basename, replaces: builtInCalled(note.basename) }] : [];
	});
	const countOf = (type: string): number => notes.filter((note) => noteTypeOf(app, note) === type).length;
	return {
		pack,
		candidates,
		tables: countOf("table"),
		generators: countOf("generator"),
		cards: countOf("card"),
		unreadable: plain.filter((_, i) => texts[i] === null).map((note) => note.basename),
	};
}

/** A table without an id of its own takes the place of the built-in that its
 * name makes the id of (`asBefore` in `registry.ts` for the second). */
function builtInCalled(name: string): string | undefined {
	return CORE_TABLES.find(({ id }) => id === slugify(name) || id === asciiSlug(name))?.name;
}

/** The notes' texts, null for one that can't be read or takes too long. */
async function readAll(app: App, notes: readonly TFile[]): Promise<(string | null)[]> {
	const texts: (string | null)[] = notes.map(() => null);
	let timer = 0;
	const tooLate = new Promise<null>((resolve) => {
		timer = window.setTimeout(() => resolve(null), READ_MS);
	});
	let next = 0;
	const read = async (): Promise<void> => {
		for (let i = next++; i < notes.length; i = next++) {
			texts[i] = await Promise.race([app.vault.cachedRead(notes[i]).catch(() => null), tooLate]);
		}
	};
	await Promise.all(Array.from({ length: READERS }, read));
	window.clearTimeout(timer);
	return texts;
}

/** The path of the note of a pack called `name` in `folder`. That is the note of
 * that name, if there is one to spare, else a new one. `tables`: the notes that
 * are going to be tables, which can't be both. */
export function packNotePath(app: App, folder: string, name: string, tables: readonly string[]): string {
	const safeName = toSafeFilename(name);
	const path = `${folder}/${safeName}.md`;
	// Linux can have "dark.md" beside "Dark.md".
	const own = app.vault.getFileByPath(path) ?? app.vault.getFileByPath(whatIsAt(app, path)?.path ?? path);
	return own && noteTypeOf(app, own) === undefined && !tables.includes(own.path)
		? own.path
		: freeNotePath(app, folder, safeName, `${safeName} pack`);
}

/** Make `folder` a pack, and return the path of its note (`packNotePath`). If
 * the note is there already, its text stays. */
export async function makePackNote(app: App, folder: string, name: string, tables: readonly string[]): Promise<string> {
	const path = packNotePath(app, folder, name, tables);
	if (app.vault.getFileByPath(path)) await patchLazyFrontmatter(app, path, PACK_CODEC, (fm) => fm);
	else await createLazyNote(app, path, PACK_CODEC.write({}), "");
	return path;
}

/** Make tables of these notes. Returns the paths of those that couldn't be
 * written to; the others don't wait for them. */
export async function markAsTables(app: App, paths: readonly string[]): Promise<string[]> {
	const results = await Promise.allSettled(paths.map((path) => patchLazyFrontmatter(app, path, TABLE_CODEC, (fm) => fm)));
	return paths.filter((path, i) => {
		const result = results[i];
		if (result.status === "rejected") console.error(`Strong Start: couldn't make a table of ${path}`, result.reason);
		return result.status === "rejected";
	});
}
