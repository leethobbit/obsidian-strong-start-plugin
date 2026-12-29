// Pure — no `obsidian` import. A pack is a folder with a pack note in it
// (SCHEMA.md "Pack"): the tables in that folder and below are the pack's.

import type { LazyCodec } from "../lib/frontmatter";
import type { RollTable } from "./types";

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

/** A pack note says no more than that it is one (SCHEMA.md "Pack"). */
export const PACK_CODEC: LazyCodec<object> = { type: "pack", read: () => ({}), write: () => ({ type: "pack" }) };

/** Tells the listed tables apart. Their ids don't: a pack can have an id that
 * another pack has, or the GM. */
export function tableKey(table: RollTable): string {
	return table.pack === undefined ? table.id : (table.path ?? table.id);
}
