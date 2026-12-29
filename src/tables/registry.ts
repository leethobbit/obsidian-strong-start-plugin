// Pure — no `obsidian` import. Merges core + user tables; user tables shadow
// core tables by id — that IS the customization mechanism (AGENTS.md "Built-in
// content"). M5 wires real user-authored tables (parsed from `type: table`
// notes) through this same `buildRegistry(core, user)` seam; M3 only ever
// calls it with `user` omitted.

import { asciiSlug, slugify } from "../lib/slug";
import type { RollTable } from "./types";

/** Has a letter or digit; without one, every name makes the same slug. */
const NAME_RE = /[\p{L}\p{N}]/u;

export interface TableRegistry {
	/** By id, or by the name of a user table: that is what a GM sees. Also a
	 * built-in that isn't listed: a GM's own table can name it in braces, and
	 * their tables are shared by all campaigns. */
	get(id: string): RollTable | undefined;
	/** The tables to offer. */
	all(): RollTable[];
}

/** `hidden`: the features whose tables aren't listed. Asked each time, because
 * another campaign can be open by then. */
export function buildRegistry(
	core: readonly RollTable[],
	user: readonly RollTable[] = [],
	hidden: () => ReadonlySet<string> = () => new Set()
): TableRegistry {
	const byId = new Map<string, RollTable>();
	for (const table of core) byId.set(table.id, table);
	const builtIn = new Set(byId.keys());
	// Inserted after core, so a same-id user table overwrites (shadows) it —
	// `Map` preserves the later `set()`'s value.
	for (const table of withOwnIds(user.map((table) => asBefore(table, builtIn)))) byId.set(table.id, table);

	const byName = new Map<string, RollTable>();
	const users = [...byId.values()].filter((table) => table.source === "user");
	// The id last: it can be the name a table had before it was renamed.
	for (const nameOf of [(table: RollTable) => slugify(table.name), (table: RollTable) => asciiSlug(table.name), (table: RollTable) => asciiSlug(table.id)]) {
		for (const table of users) {
			const name = nameOf(table);
			if (name.length > 0 && !byName.has(name)) byName.set(name, table);
		}
	}
	/** A name in braces; also one a table had before, which is its id now. */
	const named = (name: string): RollTable | undefined => {
		const slug = slugify(name);
		const byOldName = byId.get(slug);
		return byName.get(slug) ?? (byOldName?.source === "user" ? byOldName : undefined);
	};

	return {
		get: (id) => byId.get(id) ?? byName.get(id) ?? (NAME_RE.test(id) ? named(id) : undefined),
		all: () => listed([...byId.values()], hidden()),
	};
}

/** Without the tables of hidden features. */
export function listed(tables: readonly RollTable[], hidden: ReadonlySet<string>): RollTable[] {
	return tables.filter(({ feature }) => feature === undefined || !hidden.has(feature));
}

/** Up to 0.7.0 only a-z and digits counted in a name, so "NPC names (имена)"
 * replaced the built-in `npc-names`. It still does. */
function asBefore(table: RollTable, builtIn: ReadonlySet<string>): RollTable {
	const id = asciiSlug(table.name);
	return table.id === slugify(table.name) && builtIn.has(id) ? { ...table, id } : table;
}

/** Two notes can claim one id, a copied note for example. The one that is named
 * like the id keeps it, else the first by path; the others go by their name, so
 * that no table disappears behind another. */
function withOwnIds(user: readonly RollTable[]): RollTable[] {
	const rank = (table: RollTable): string =>
		`${table.id === slugify(table.name) ? 0 : 1}${(table.path ?? "").replace(/\.md$/, "")}`;
	const sorted = [...user].sort((a, b) => (rank(a) < rank(b) ? -1 : 1));
	const owners = new Map<string, RollTable>();
	for (const table of sorted) if (!owners.has(table.id)) owners.set(table.id, table);

	const taken = new Set(owners.keys());
	return sorted.map((table) => {
		if (owners.get(table.id) === table) return table;
		let id = slugify(table.name);
		for (let n = 2; taken.has(id); n++) id = `${table.id}-${n}`;
		taken.add(id);
		return { ...table, id };
	});
}
