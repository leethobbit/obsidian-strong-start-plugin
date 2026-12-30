// Pure — no `obsidian` import. Merges built-in and user tables. A user table
// replaces a built-in with its id: that IS the customization mechanism
// (AGENTS.md "Built-in content"). Each pack is a shelf of its own beside the
// GM's own tables, so that two packs can both have an "Encounters".

import { asciiSlug, slugify } from "../lib/slug";
import { byPlace, isBuiltIn } from "./packs";
import type { RollTable, TableCategory } from "./types";

/** Has a letter or digit; without one, every name makes the same slug. */
const NAME_RE = /[\p{L}\p{N}]/u;

export interface TableRegistry {
	/** By id, or by the name of a user table: that is what a GM sees. `from` is
	 * what asks, a table or a generator: in a pack, a name means that pack's first.
	 * Then come the GM's own tables, the open campaign's packs and the
	 * built-ins. Also finds what isn't listed: a hidden built-in and, last, a pack
	 * that this campaign doesn't use. A GM's own table can name either in braces,
	 * and their tables are shared by all campaigns. What is in a pack doesn't find
	 * such a pack: it would work only for a GM who happens to have both. */
	get(id: string, from?: Pick<RollTable, "pack">): RollTable | undefined;
	/** What a pack's note means by it: the pack's own, the GM's or a built-in,
	 * whichever campaign is open. Never another pack's. */
	inPack(id: string, pack: string): RollTable | undefined;
	/** The tables to offer. Two can have one id (`tableKey` in `packs.ts`). */
	all(): RollTable[];
}

export interface LiveRegistry extends TableRegistry {
	/** For asking a lot at once, as a list of all tables does: works out only
	 * once which packs the open campaign has. Don't keep it. */
	snapshot(): TableRegistry;
}

/** `hidden`: the features whose tables aren't listed. `packsInUse`: the open
 * campaign's packs (paths), the first one ahead. Both are asked each time,
 * because another campaign can be open by then. */
export function buildRegistry(
	core: readonly RollTable[],
	user: readonly RollTable[] = [],
	hidden: () => ReadonlySet<string> = () => new Set(),
	packsInUse: () => readonly string[] = () => []
): LiveRegistry {
	const builtIn = new Map(core.map((table) => [table.id, table]));
	const shelfOf = (pack: string | undefined): Shelf => new Shelf(user.filter((table) => table.pack === pack), builtIn);
	const own = shelfOf(undefined);
	const packs = new Map([...new Set(user.flatMap(({ pack }) => pack ?? []))].sort(byPlace).map((pack) => [pack, shelfOf(pack)]));
	/** The GM didn't put the built-in ones there: one that isn't used is no help. */
	const inVault = [...packs].flatMap(([pack, shelf]) => (isBuiltIn(pack) ? [] : [shelf]));
	const inUse = (): Shelf[] => (packs.size === 0 ? [] : packsInUse().flatMap((pack) => packs.get(pack) ?? []));

	const registry = (used: () => readonly Shelf[], hiddenNow: () => ReadonlySet<string>): TableRegistry => ({
		get: (id, from) => {
			const asking = from?.pack === undefined ? undefined : packs.get(from.pack);
			// Not by `asking`: a pack with nothing but generators has no shelf.
			const unused = from?.pack === undefined ? inVault : [];
			return asking?.find(id) ?? own.find(id) ?? firstFound(used(), id) ?? builtIn.get(id) ?? firstFound(unused, id);
		},
		inPack: (id, pack) => packs.get(pack)?.find(id) ?? own.find(id) ?? builtIn.get(id),
		all: () => {
			const shelves = used();
			const isReplaced = (table: RollTable): boolean => table.source === "core" && shelves.some(({ byId }) => byId.has(table.id));
			return [
				...listed(own.withBuiltIn, hiddenNow()).filter((table) => !isReplaced(table)),
				...shelves.flatMap(({ byId }) => [...byId.values()]),
			];
		},
	});

	return {
		...registry(inUse, hidden),
		snapshot: () => {
			const [used, hiddenNow] = [inUse(), hidden()];
			return registry(
				() => used,
				() => hiddenNow
			);
		},
	};
}

function firstFound(shelves: readonly Shelf[], id: string): RollTable | undefined {
	for (const shelf of shelves) {
		const table = shelf.find(id);
		if (table) return table;
	}
	return undefined;
}

/** Without the tables of hidden features. */
export function listed(tables: readonly RollTable[], hidden: ReadonlySet<string>): RollTable[] {
	return tables.filter(({ feature }) => feature === undefined || !hidden.has(feature));
}

/** Without the built-ins of the categories that a campaign hides. Only for a list
 * the GM picks from: `all()` still has them, because the generators go by it. */
export function withoutHidden(tables: readonly RollTable[], hidden: ReadonlySet<TableCategory>): RollTable[] {
	return tables.filter(({ source, category }) => source === "user" || category === undefined || !hidden.has(category));
}

/** User tables that share their ids and names: the GM's own, or one pack's. */
class Shelf {
	readonly byId: ReadonlyMap<string, RollTable>;
	/** The built-ins, each with this shelf's table in its place if there is one,
	 * then the others. */
	readonly withBuiltIn: readonly RollTable[];
	private readonly byName = new Map<string, RollTable>();

	constructor(
		tables: readonly RollTable[],
		private readonly builtIn: ReadonlyMap<string, RollTable>
	) {
		this.byId = new Map(withOwnIds(tables.map((table) => asBefore(table, builtIn))).map((table) => [table.id, table]));
		this.withBuiltIn = [...new Map([...builtIn, ...this.byId]).values()];
		// In this order: of two tables with one name, the one in a built-in's
		// place has it.
		const users = this.withBuiltIn.filter((table) => table.source === "user");
		// The id last: it can be the name a table had before it was renamed.
		for (const nameOf of [(table: RollTable) => slugify(table.name), (table: RollTable) => asciiSlug(table.name), (table: RollTable) => asciiSlug(table.id)]) {
			for (const table of users) {
				const name = nameOf(table);
				if (name.length > 0 && !this.byName.has(name)) this.byName.set(name, table);
			}
		}
	}

	/** A name alone doesn't take a built-in's id. */
	find(id: string): RollTable | undefined {
		return this.byId.get(id) ?? (this.builtIn.has(id) ? undefined : (this.byName.get(id) ?? this.named(id)));
	}

	/** A name in braces; also one a table had before, which is its id now. */
	private named(name: string): RollTable | undefined {
		if (!NAME_RE.test(name)) return undefined;
		const slug = slugify(name);
		return this.byName.get(slug) ?? this.byId.get(slug);
	}
}

/** Up to 0.7.0 only a-z and digits counted in a name, so "NPC names (имена)"
 * replaced the built-in `npc-names`. It still does. */
function asBefore(table: RollTable, builtIn: ReadonlyMap<string, RollTable>): RollTable {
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
