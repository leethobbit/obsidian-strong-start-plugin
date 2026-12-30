// Pure — no `obsidian` import. A pack is a folder with a pack note in it
// (SCHEMA.md "Pack"): the tables in that folder and below are the pack's.

import { asciiSlug, slugify } from "../lib/slug";
import type { PackFm, StepTable } from "./pack-schema";
import type { TableRegistry } from "./registry";
import type { RollTable } from "./types";

/** A pack note, and what it says. */
export interface PackNote {
	path: string;
	says: PackFm;
}

const folderOf = (path: string): string => path.slice(0, path.lastIndexOf("/") + 1);
const byPath = (a: string, b: string): number => (a < b ? -1 : 1);

/** The pack that the note at `path` belongs to, by the paths of all pack notes:
 * the nearest at or above it. Of two in one folder the one with the shorter
 * name: the other can be its copy ("Dark 1", "Copy of Dark"). One in the vault's
 * root has no folder of its own, and would take every table there is. */
export function packOf(packs: readonly string[], path: string): string | undefined {
	return packs
		.filter((pack) => folderOf(pack).length > 0 && path.startsWith(folderOf(pack)))
		.sort((a, b) => folderOf(b).length - folderOf(a).length || a.length - b.length || byPath(a, b))[0];
}

/** By name. Where a link fits several, the first counts, so everything that
 * looks up links has to use this order. */
export function sortPacks(paths: readonly string[]): string[] {
	const name = (path: string): string => packName(path).toLowerCase();
	return [...paths].sort((a, b) => name(a).localeCompare(name(b), undefined, { numeric: true }) || byPath(a, b));
}

export function packName(pack: string): string {
	return pack.slice(pack.lastIndexOf("/") + 1).replace(/\.md$/, "");
}

/** What the first of these packs to say anything about it says. */
export function firstSaid<K extends keyof PackFm>(packs: readonly PackNote[], what: K): PackFm[K] {
	return packs.find(({ says }) => says[what] !== undefined)?.says[what];
}

/** The table that the first of these packs names for it. One that names a table
 * that isn't there is passed over. */
export function namedTable(packs: readonly PackNote[], what: StepTable, registry: Pick<TableRegistry, "inPack">): RollTable | undefined {
	for (const { path, says } of packs) {
		const name = says[what];
		const table = name === undefined ? undefined : registry.inPack(name, path);
		if (table) return table;
	}
	return undefined;
}

/** Tells the listed tables apart. Their ids don't: a pack can have an id that
 * another pack has, or the GM. */
export function tableKey(table: RollTable): string {
	return table.pack === undefined ? table.id : (table.path ?? table.id);
}

/** For a list of a pack's tables: the name, with the folder within the pack if
 * another of them has that name. */
export function nameInPack(table: RollTable, tables: readonly RollTable[]): string {
	const { name, path = "", pack = "" } = table;
	const folder = folderOf(path).slice(folderOf(pack).length, -1);
	const isShared = tables.some((other) => other !== table && other.name.toLowerCase() === name.toLowerCase());
	return isShared && folder.length > 0 ? `${name} (${folder})` : name;
}

/** Those of `tables` whose id is from their note or their name. Of two with one
 * name the second goes by a number ("encounters-2"), which a third one would take
 * over. `inNotes`: all user tables with the ids that their notes give them. */
export function withLastingId(tables: readonly RollTable[], inNotes: readonly RollTable[]): RollTable[] {
	const ids = new Map(inNotes.map(({ path, id }) => [path, id]));
	return tables.filter(({ source, id, name, path }) => source === "core" || [ids.get(path), slugify(name), asciiSlug(name)].includes(id));
}

/** "Encounters (Shadowdark)" */
export function tableLabel({ name, pack }: RollTable): string {
	return pack === undefined ? name : `${name} (${packName(pack)})`;
}
