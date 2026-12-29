// Pure — no `obsidian` import. Lenient reader / strict writer for the custom
// table note type (SCHEMA.md "Custom table — type: table"). When `tableId` is
// absent, callers default it to the note's filename slug (`table-store.ts`)
// rather than here, since that default needs the file's basename, which isn't
// part of the frontmatter object.
import type { LazyCodec } from "../lib/frontmatter";
import { TABLE_CATEGORIES, type TableCategory } from "./types";

export interface TableFm {
	tableId?: string;
	/** The heading it goes under in its pack's list. */
	category?: TableCategory;
}

export function readTableFm(fm: unknown): TableFm | null {
	if (typeof fm !== "object" || fm === null) return null;
	const source = fm as Record<string, unknown>;
	const tableId = typeof source.tableId === "string" && source.tableId.length > 0 ? source.tableId : undefined;
	return { tableId, category: readCategory(source.category) };
}

/** However it is written. */
export function readCategory(value: unknown): TableCategory | undefined {
	const text = typeof value === "string" ? value.trim().toLowerCase() : "";
	return TABLE_CATEGORIES.find((category) => category === text);
}

export function writeTableFm(model: TableFm): Record<string, unknown> {
	return { type: "table", tableId: model.tableId ?? "", category: model.category ?? "" };
}

export const TABLE_CODEC: LazyCodec<TableFm> = { type: "table", read: readTableFm, write: writeTableFm };
