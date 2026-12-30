// Pure — no `obsidian` import.

import type { BuiltInNote } from "../../tables/built-in-packs";

/** A table of a built-in pack, a list row for each result. */
export function tableNote(folder: string, category: "items" | "monsters", name: string, rows: readonly string[]): BuiltInNote {
	return { name, folder, fm: { type: "table", category }, body: rows.map((row) => `- ${row}\n`).join("") };
}
