// Pure — no `obsidian` import. Shared shapes for the rolling engine
// (`dice.ts`/`roll.ts`/`registry.ts`) and vendored content (`src/content/`).

export const TABLE_CATEGORIES = ["characters", "places", "plots", "items", "monsters"] as const;
export type TableCategory = (typeof TABLE_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<TableCategory, string> = {
	characters: "Characters",
	places: "Places",
	plots: "Plots",
	items: "Items",
	monsters: "Monsters",
};

export interface TableRow {
	text: string;
	/** Relative weight for the weighted pick; defaults to 1 when omitted. */
	weight?: number;
}

export interface RollTable {
	/** Stable, kebab-case, forever (deep-linked from chips, referenced by
	 * `{{...}}` template tokens, and — from M5 — shadowed by user tables of
	 * the same id). Never rename an existing table's id. */
	id: string;
	/** Sentence-case display name shown in the tables panel and roll-chip
	 * source lines. For a user table this is always the note's basename —
	 * the display name lives on the filesystem, not in frontmatter. */
	name: string;
	/** A user table has one only if its note names it, and only a pack's tables
	 * are grouped by it: the GM's own are one list, "My tables". */
	category?: TableCategory;
	source: "core" | "user";
	/** The feature a built-in belongs to (`src/features.ts`): where that doesn't
	 * show, the table isn't listed. */
	feature?: string;
	rows: TableRow[];
	/** Vault path of the backing note — only set for `source: "user"` tables
	 * (core tables are vendored TS, not notes). Powers the tables panel's
	 * Edit/Open note affordances. No note is there for one of a built-in pack
	 * (`isBuiltIn` in `packs.ts`). */
	path?: string;
	/** Vault path of the note of the pack it belongs to (`packs.ts`). Absent for
	 * built-ins and the GM's own tables. */
	pack?: string;
}

/** One step of a roll's derivation — a table pick or a `{{dice}}` sub-roll —
 * powering the tables panel's "how this rolled" trace. */
export interface RollStep {
	tableId?: string;
	dice?: string;
	result: string;
}

export interface RollResult {
	text: string;
	trace: RollStep[];
}
