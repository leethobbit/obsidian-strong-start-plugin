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

/** Ahead of the id of a pack that is in the plugin's code (`built-in-packs.ts`),
 * in a campaign's `packs` and in the paths of what is in the pack. */
const BUILT_IN = "built-in:";
/** Also as someone would write it by hand, or as a link. */
const BUILT_IN_RE = /^(?:\[\[)?\s*built-in:\s*([a-z0-9-]+)\s*(?:\|[^\]]*)?(?:\]\])?$/i;

/** The id in an entry that names a built-in pack; undefined for any other. */
export function builtInId(entry: string): string | undefined {
	return BUILT_IN_RE.exec(entry.trim())?.[1].toLowerCase();
}

/** "built-in:draw-steel" */
export function builtInEntry(id: string): string {
	return BUILT_IN + id;
}

/** Whether there is no note at this path, because it is one of a built-in pack. */
export function isBuiltIn(path: string): boolean {
	return path.startsWith(BUILT_IN);
}

/** What a campaign's `packs` says for the built-in pack whose note is at `path`. */
export function builtInEntryAt(path: string): string {
	return path.slice(0, path.indexOf("/"));
}

const folderOf = (path: string): string => path.slice(0, path.lastIndexOf("/") + 1);
const byPath = (a: string, b: string): number => (a < b ? -1 : 1);

/** Packs by path, those in the vault first: the GM put them there. */
export function byPlace(a: string, b: string): number {
	return Number(isBuiltIn(a)) - Number(isBuiltIn(b)) || byPath(a, b);
}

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

/** For a heading or a list of packs: a copy has the name of the built-in one. */
export function packTitle(pack: string): string {
	return isBuiltIn(pack) ? `${packName(pack)} · built in` : packName(pack);
}

/** What the first of these packs to say anything about it says. */
export function firstSaid<K extends keyof PackFm>(packs: readonly PackNote[], what: K): PackFm[K] {
	return packs.find(({ says }) => says[what] !== undefined)?.says[what];
}

/** The names that a pack has for the tables of a step. */
export function tablesSaid(says: PackFm, what: StepTable): string[] {
	return says[what] ?? [];
}

/** Such a list after boxes were ticked (`true`) or unticked. `names` has the pack's own
 * tables in the order of the boxes. The first of the list is the one to start with, so a
 * list in that order stays in it; in any other, what is new goes to the end. */
export function withTicked(said: readonly string[], names: readonly string[], changed: ReadonlyMap<string, boolean>): string[] {
	const kept = said.filter((name) => changed.get(name) !== false);
	const all = [...kept, ...names.filter((name) => changed.get(name) === true && !kept.includes(name))];
	const places = said.map((name) => names.indexOf(name));
	const isInOrder = places.every((place, i) => place > (places[i - 1] ?? -1));
	return isInOrder ? all.sort((a, b) => names.indexOf(a) - names.indexOf(b)) : all;
}

export interface NamedTable {
	/** As the pack's note has it. */
	name: string;
	table: RollTable;
}

/** The tables that the first of these packs names for it, each once. What isn't
 * there is left out, and a pack of which nothing is left is passed over. */
export function namedTables(packs: readonly PackNote[], what: StepTable, registry: Pick<TableRegistry, "inPack">): NamedTable[] {
	for (const { path, says } of packs) {
		const found = new Map<RollTable, NamedTable>();
		for (const name of tablesSaid(says, what)) {
			const table = registry.inPack(name, path);
			if (table && !found.has(table)) found.set(table, { name, table });
		}
		if (found.size > 0) return [...found.values()];
	}
	return [];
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

/** "Encounters (Shadowdark)", or "… (Shadowdark · built in)": a copy that was
 * changed gives other results than the original. */
export function tableLabel({ name, pack }: RollTable): string {
	return pack === undefined ? name : `${name} (${packTitle(pack)})`;
}
