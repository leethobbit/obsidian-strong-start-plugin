// Pure — no `obsidian` import. Composes a treasure suggestion from the core
// treasure/flavor tables — mirrors the resource doc's own guidance ("you can
// use the Condition, Description, and Origin table... to give such items
// additional flavor") rather than inventing a new combination.

import { rollTable } from "../tables/roll";
import type { TableRegistry } from "../tables/registry";
import type { GeneratedLine, GeneratedResult } from "./types";

const LINE_TABLES: ReadonlyArray<{ label: string; tableId: string }> = [
	{ label: "Treasure", tableId: "core-treasure" },
	{ label: "Magical item", tableId: "treasure-magical" },
	{ label: "Condition", tableId: "core-condition" },
	{ label: "Description", tableId: "core-description" },
	{ label: "Origin", tableId: "core-origin" },
];

function rollLine(registry: TableRegistry, rng: () => number, label: string, tableId: string): GeneratedLine {
	const result = rollTable(tableId, registry, rng);
	return { label, text: result?.text ?? "—", tableId };
}

/** Without the line of 5e magic items where the 5e tools don't show, unless the
 * GM has a table of their own in its place. */
export function generateTreasure(registry: TableRegistry, rng: () => number): GeneratedResult {
	const offered = new Set(registry.all().map((table) => table.id));
	return {
		kind: "treasure",
		title: "Generated treasure",
		lines: LINE_TABLES.filter(({ tableId }) => offered.has(tableId)).map(({ label, tableId }) =>
			rollLine(registry, rng, label, tableId)
		),
	};
}
