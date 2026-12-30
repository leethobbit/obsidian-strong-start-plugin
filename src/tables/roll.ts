// Pure — no `obsidian` import. Weighted table roll + `{{...}}` template
// expansion (a dice expression or a nested table-id reference, dice syntax
// tried first per SCHEMA.md's custom-table contract). Recursion depth cap 8,
// cycle-safe: unresolvable or cyclic placeholders are left literal in the
// output rather than throwing — this module never surfaces an error, it
// just fails soft (the GM sees `{{whatever}}` verbatim and can fix the table).

import { parseDice, rollDice } from "./dice";
import type { TableRegistry } from "./registry";
import type { RollResult, RollTable, TableRow } from "./types";

const MAX_DEPTH = 8;
const PLACEHOLDER_RE = /\{\{([^{}]*)\}\}/g;

/** The table names and dice in a row's `{{...}}`. */
export function placeholders(text: string): string[] {
	return [...text.matchAll(PLACEHOLDER_RE)].map((match) => match[1].trim());
}

/** What to write in braces to roll on this table. By its id "d20-1" would be
 * dice, by its name "d20 1" it isn't. */
export function nameInBraces({ id, name }: Pick<RollTable, "id" | "name">): string {
	return parseDice(id) === null ? id : name;
}

/** Roll on a table: one of the registry's, or whatever has that id there. */
export function rollTable(what: string | RollTable, registry: TableRegistry, rng: () => number): RollResult | null {
	const table = typeof what === "string" ? registry.get(what) : what;
	if (!table) return null;
	const trace: RollResult["trace"] = [];
	const text = expandTable(table, typeof what === "string" ? what : table.id, registry, rng, 0, new Set(), trace);
	return text === null ? null : { text, trace };
}

/** Roll what is in the braces of a text that isn't a table's entry. `from`: the
 * pack it is in, if any, whose tables count first. */
export function rollText(text: string, registry: TableRegistry, rng: () => number, from: Pick<RollTable, "pack">): string {
	return expandText(text, from, registry, rng, 0, new Set(), []);
}

/** The names in a text's braces that nothing can be rolled for: no such table,
 * or one without entries. */
export function unrollable(text: string, registry: TableRegistry, from: Pick<RollTable, "pack">): string[] {
	return placeholders(text).filter((name) => {
		const table = name.length > 0 && parseDice(name) === null ? registry.get(name, from) : null;
		return table !== null && totalWeight(table?.rows ?? []) <= 0;
	});
}

/** "d6 · 3 entries": the die that a table stands for, weights included. */
export function tableSize(rows: readonly TableRow[]): string {
	return `d${totalWeight(rows)} · ${rows.length} ${rows.length === 1 ? "entry" : "entries"}`;
}

function totalWeight(rows: readonly TableRow[]): number {
	return rows.reduce((sum, row) => sum + (row.weight ?? 1), 0);
}

function pickWeighted(table: RollTable, rng: () => number): string | null {
	if (table.rows.length === 0) return null;

	const total = totalWeight(table.rows);
	if (total <= 0) return null;

	let roll = rng() * total;
	for (let i = 0; i < table.rows.length; i++) {
		roll -= table.rows[i].weight ?? 1;
		if (roll < 0) return table.rows[i].text;
	}
	// Floating-point edge case: roll landed exactly on the running total.
	return table.rows[table.rows.length - 1].text;
}

/** `calledAs`: for the trace, what the GM wrote. The stack holds tables, not
 * ids: two packs can have a table with the same one. */
function expandTable(
	table: RollTable,
	calledAs: string,
	registry: TableRegistry,
	rng: () => number,
	depth: number,
	stack: ReadonlySet<RollTable>,
	trace: RollResult["trace"]
): string | null {
	if (depth > MAX_DEPTH || stack.has(table)) return null;

	const picked = pickWeighted(table, rng);
	if (picked === null) return null;

	trace.push({ tableId: calledAs, result: picked });
	return expandText(picked, table, registry, rng, depth + 1, new Set([...stack, table]), trace);
}

function expandText(
	text: string,
	from: Pick<RollTable, "pack">,
	registry: TableRegistry,
	rng: () => number,
	depth: number,
	stack: ReadonlySet<RollTable>,
	trace: RollResult["trace"]
): string {
	return text.replace(PLACEHOLDER_RE, (match, rawToken: string) => {
		const token = rawToken.trim();
		if (token.length === 0) return match;

		// Dice syntax is tried first; only if that fails is the token treated
		// as a table id (SCHEMA.md).
		const dice = rollDice(token, rng);
		if (dice) {
			trace.push({ dice: token, result: String(dice.total) });
			return String(dice.total);
		}

		// No such table, no rows, a circle, or too deep: leave it as written.
		const next = registry.get(token, from);
		return (next && expandTable(next, token, registry, rng, depth, stack, trace)) ?? match;
	});
}
