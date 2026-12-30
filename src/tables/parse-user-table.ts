// Pure — no `obsidian` import. Parses a custom table note's BODY into
// `TableRow[]` per SCHEMA.md ("Custom table — type: table"), first match
// wins: a die-range markdown table, else a top-level bullet list. Row text
// keeps `{{...}}` placeholders intact — `tables/roll.ts` expands them at
// roll time, this module never looks inside them.
//
// `renderTableBody` writes a brand-new note (an H1 + bullet list);
// `replaceTableRows` is how an existing note is edited — it changes row lines
// only, so everything else the GM wrote there stays. `parseWeightedLines`/
// `renderWeightedLines` are the plain-line ("no bullet marker") variants the
// table-editor-modal's textarea uses for its live count/preview — kept here
// rather than inlined in the modal so they stay unit-testable without an
// Obsidian runtime (house rule: pure logic stays Obsidian-free).

import type { TableRow } from "./types";

// Digit ranges ("1", "2-5", "6-10"), tolerating spaces around the dash and an
// en dash ("6–10") in place of a hyphen.
const RANGE_RE = /^(\d+)\s*(?:[-–]\s*(\d+))?$/;
// A leading "Nx " weight prefix ("3x Some text") — stripped from the row's
// text, sets its weight. Requires whitespace after the `x` so ordinary text
// starting with digits ("20xp reward") is never mistaken for a prefix.
const WEIGHT_PREFIX_RE = /^(\d+)\s*x\s+(.+)$/i;
// Top-level bullets only: no leading whitespace before the marker.
const BULLET_RE = /^[-*]\s+(.*)$/;

interface DieRange {
	start: number;
	end: number;
}

/** The ranges in a table's first column, or null if one of them isn't any. The
 * "00" of percentile dice is 100, unless the numbers start with it. */
function parseRanges(cells: readonly string[]): DieRange[] | null {
	const ranges: DieRange[] = [];
	for (const cell of cells) {
		const match = RANGE_RE.exec(cell.trim());
		if (!match) return null;
		const isSingle = match[2] === undefined;
		const start = isSingle && match[1] === "00" && ranges.length > 0 ? 100 : Number(match[1]);
		const end = isSingle ? start : match[2] === "00" ? 100 : Number(match[2]);
		if (end < start) return null;
		ranges.push({ start, end });
	}
	return ranges;
}

/** Stands in for an escaped pipe while a row is split (private-use char). */
const ESCAPED_PIPE = "\uE000";

/** Split one `|`-delimited row into trimmed cells, dropping the empty cells
 * produced by a row's outer pipes ("| a | b |") if present — outer pipes are
 * optional in GFM, so a row without them splits cleanly too. An escaped pipe
 * (`[[note\\|alias]]`) is text, not a separator. */
function splitTableRow(line: string): string[] {
	let cells = line.split("\\|").join(ESCAPED_PIPE).split("|");
	if (cells.length > 1 && cells[0].trim() === "") cells = cells.slice(1);
	if (cells.length > 1 && cells[cells.length - 1].trim() === "") cells = cells.slice(0, -1);
	return cells.map((cell) => cell.split(ESCAPED_PIPE).join("|").trim());
}

function isSeparatorRow(cells: readonly string[]): boolean {
	return cells.length > 0 && cells.every((cell) => /^:?-+:?$/.test(cell));
}

/** Every GFM-style table block in `lines`, in document order, as the line
 * numbers of its data rows only (header + separator are consumed to find the
 * block but never inspected — the shadowing rule only cares about data rows'
 * first column). */
function findTableBlocks(lines: readonly string[]): number[][] {
	const blocks: number[][] = [];
	let i = 0;
	while (i < lines.length) {
		const header = lines[i];
		const separator = lines[i + 1];
		if (
			!header.includes("|") ||
			separator === undefined ||
			!separator.includes("|") ||
			!isSeparatorRow(splitTableRow(separator))
		) {
			i++;
			continue;
		}
		const dataRows: number[] = [];
		let j = i + 2;
		while (j < lines.length && lines[j].trim().length > 0 && lines[j].includes("|")) {
			dataRows.push(j);
			j++;
		}
		blocks.push(dataRows);
		i = j;
	}
	return blocks;
}

const CELL_JOIN = " — ";

function withoutTrailingEmpty(cells: readonly string[]): string[] {
	let end = cells.length;
	while (end > 0 && cells[end - 1].length === 0) end--;
	return cells.slice(0, end);
}

/** One row's text, from its cells after the range. */
function joinCells(cells: readonly string[]): string {
	return withoutTrailingEmpty(cells).join(CELL_JOIN).trim();
}

/** A table block qualifies only when it has at least one data row and every
 * one of them has a first column that parses as a die range — one
 * non-range row disqualifies the whole block (SCHEMA.md: "A table whose
 * first column isn't ranges is ignored"), falling through to the next
 * candidate table or the bullet list. Ranges needn't be contiguous or
 * complete; each row's weight is just its own range width. */
function tryDieRangeTable(dataRows: readonly string[][]): TableRow[] | null {
	if (dataRows.length === 0 || dataRows.some((cells) => cells.length < 2)) return null;
	const ranges = parseRanges(dataRows.map((cells) => cells[0]));
	return ranges?.map(({ start, end }, i) => ({ text: joinCells(dataRows[i].slice(1)), weight: end - start + 1 })) ?? null;
}

function parseWeightPrefixedLine(raw: string): TableRow {
	const match = WEIGHT_PREFIX_RE.exec(raw);
	if (!match) return { text: raw };
	return { text: match[2].trim(), weight: Number(match[1]) };
}

/** Where a note's rows can be. A generator's are only in its list: a die range
 * says to pick one of them, and a generator rolls all. */
export type RowsIn = "die table or list" | "list";

interface LocatedRows {
	rows: TableRow[];
	/** The line each row was read from. */
	at: number[];
	dieTable: boolean;
}

/** The first die-range markdown table, else the top-level bullet list (each
 * `-`/`*` line, an optional leading `Nx ` prefix setting its weight). */
function locateRows(lines: readonly string[], rowsIn: RowsIn = "die table or list"): LocatedRows {
	for (const at of rowsIn === "list" ? [] : findTableBlocks(lines)) {
		const rows = tryDieRangeTable(at.map((i) => splitTableRow(lines[i])));
		if (rows) return { rows, at, dieTable: true };
	}

	const located: LocatedRows = { rows: [], at: [], dieTable: false };
	lines.forEach((line, i) => {
		const raw = BULLET_RE.exec(line)?.[1].trim() ?? "";
		if (raw.length === 0) return;
		located.rows.push(parseWeightPrefixedLine(raw));
		located.at.push(i);
	});
	return located;
}

/** Parse a `type: table` note's body into weighted rows, first match wins per
 * SCHEMA.md. Bodies with neither shape produce no rows. */
export function parseUserTableBody(body: string, rowsIn?: RowsIn): TableRow[] {
	return locateRows(body.split(/\r?\n/), rowsIn).rows;
}

/** "d20", "2d6", "d%", "W20", "Roll", "Result", "#", or nothing. */
const DIE_HEADER_RE = /(?:^|[^\p{L}\p{N}])\d*\p{L}(?:\d|%)|\broll|\bdi(?:e|ce)\b|\bresult|^[^\p{L}]*$/iu;
/** What a table is looked up by, not rolled on, with ranges ("1-4") too. */
const LOOKUP_HEADER_RE = /\b(?:level|score|cr|challenge|year|session|date|day|page|tier|xp|dc|ac|age)s?\b/i;
/** A task, or nothing but a link. */
const NO_ENTRY_RE = /^(?:\[.\](?:\s.*)?|!?\[\[[^\]]*\]\]|\[[^\]]*\]\([^)]*\))$/;
/** Can stand around a list that is a table: a heading, tags, a block id. */
const AROUND_LIST_RE = /^(?:#.*|\^[\w-]+)?\s*$/;

export interface BodyTable {
	/** What it would roll as a table note. */
	rows: TableRow[];
	/** How many die-range tables there are. Only the first one counts. */
	dieTables: number;
	/** Someone means this to be rolled on: a table that says so in its header, or
	 * has a range of numbers for an entry and no header that says otherwise, or a
	 * note that is nothing but a list, and not one of tasks or links. */
	isMeant: boolean;
}

/** What a note that isn't a table yet would be as one. Null: nothing to roll. */
export function tableInBody(body: string): BodyTable | null {
	const lines = body.split(/\r?\n/);
	const { rows, at, dieTable } = locateRows(lines);
	if (!rows.some((row) => row.text.length > 0)) return null;
	if (dieTable) {
		const dieTables = findTableBlocks(lines).filter((block) => tryDieRangeTable(block.map((i) => splitTableRow(lines[i]))) !== null).length;
		const header = splitTableRow(lines[at[0] - 2])[0];
		const hasRange = rows.some(({ weight = 1 }) => weight > 1);
		return { rows, dieTables, isMeant: DIE_HEADER_RE.test(header) || (hasRange && !LOOKUP_HEADER_RE.test(header)) };
	}
	const inList = new Set(at.flatMap((line) => [line, ...notesUnder(lines, line).map((_, i) => line + 1 + i)]));
	const isOnlyList = lines.every((line, i) => inList.has(i) || AROUND_LIST_RE.test(line));
	return { rows, dieTables: 0, isMeant: isOnlyList && rows.length > 1 && !rows.every((row) => NO_ENTRY_RE.test(row.text)) };
}

function sameRow(a: TableRow | undefined, b: TableRow | undefined): boolean {
	return a !== undefined && b !== undefined && a.text === b.text && (a.weight ?? 1) === (b.weight ?? 1);
}

export function sameRows(a: readonly TableRow[], b: readonly TableRow[]): boolean {
	return a.length === b.length && a.every((row, i) => sameRow(row, b[i]));
}

/** The lines that belong to the bullet at `line`: the indented ones behind it,
 * and blank ones between those. */
function notesUnder(lines: readonly string[], line: number): string[] {
	let end = line + 1;
	for (let i = end; i < lines.length && /^([ \t]|$)/.test(lines[i]); i++) if (lines[i].trim().length > 0) end = i + 1;
	return lines.slice(line + 1, end);
}

/** One row of the table being saved, and the old row it continues (null for
 * an added one). */
interface EditedRow {
	row: TableRow;
	source: number | null;
}

/** Match the edited rows to the old ones: unchanged rows at both ends match
 * up, and what is left in between pairs off in order. A die table's blank rows
 * can't be shown in the editor: each goes to the first row added behind the
 * row it followed (which takes its range, unless it was given a weight), and
 * stays blank there otherwise.
 *
 * `canMove`: what is unchanged in between matches up as well, wherever it is
 * now. Not for a die table, where the numbers stay put and the texts move. */
function pairRows(before: readonly TableRow[], after: readonly TableRow[], canMove: boolean): EditedRow[] {
	const shown = before.map((_, i) => i).filter((i) => before[i].text.length > 0);
	const shorter = Math.min(shown.length, after.length);
	const same = (i: number, j: number): boolean => sameRow(before[shown[i]], after[j]);
	let head = 0;
	while (head < shorter && same(head, head)) head++;
	let tail = 0;
	while (tail < shorter - head && same(shown.length - 1 - tail, after.length - 1 - tail)) tail++;

	const edited = after.map((row, i): EditedRow => {
		if (i >= after.length - tail) return { row, source: shown[shown.length - (after.length - i)] };
		return { row, source: i < head || (!canMove && i < shown.length - tail) ? shown[i] : null };
	});
	if (canMove) {
		const free = shown.slice(head, shown.length - tail);
		const middle = edited.slice(head, after.length - tail);
		for (const entry of middle) {
			const at = free.findIndex((source) => sameRow(before[source], entry.row));
			if (at !== -1) entry.source = free.splice(at, 1)[0];
		}
		// A reworded row is one that is still missing at that place.
		middle.forEach((entry, i) => {
			if (entry.source !== null) return;
			const above = i > 0 ? middle[i - 1].source : -1;
			const below = middle.slice(i + 1).find(({ source }) => source !== null)?.source ?? before.length;
			const at = free.findIndex((source) => above !== null && source > above && (below < above || source < below));
			if (at !== -1) entry.source = free.splice(at, 1)[0];
		});
	}
	before.forEach((row, i) => {
		if (row.text.length > 0) return;
		let behind = -1;
		edited.forEach(({ source }, j) => {
			if (source !== null && source < i) behind = j;
		});
		const added = edited[behind + 1];
		if (added === undefined || added.source !== null) edited.splice(behind + 1, 0, { row, source: i });
		else edited[behind + 1] = { row: { ...added.row, weight: added.row.weight ?? row.weight }, source: i };
	});
	return edited;
}

/** The inverse of `joinCells`: edited text spread over the row's `old` cells
 * again, or over the table's `columns` for a new row. The separator can also
 * occur inside a cell, so an edit that keeps their number keeps each cell's
 * share of them. */
function splitCells(text: string, columns: number, old: readonly string[]): string[] {
	// An empty first cell lost its leading space when the text was trimmed.
	const parts = (text.startsWith(CELL_JOIN.trimStart()) ? ` ${text}` : text).split(CELL_JOIN);
	const filled = withoutTrailingEmpty(old);
	const shares = filled.map((cell) => cell.split(CELL_JOIN).length);
	if (shares.reduce((sum, n) => sum + n, 0) === parts.length) {
		const cells = shares.map((n) => parts.splice(0, n).join(CELL_JOIN));
		return [...cells, ...old.slice(filled.length)];
	}
	if (parts.length <= columns) return parts;
	return [...parts.slice(0, columns - 1), parts.slice(columns - 1).join(CELL_JOIN)];
}

/** The die range of each edited row. A table numbered without gaps stays that
 * way. In any other, the numbers mean something to the GM, so every existing
 * row keeps its own and a new range goes behind the row above it, or behind
 * the highest number when that is taken. */
function dieRanges(old: readonly DieRange[], oldRows: readonly TableRow[], edited: readonly EditedRow[]): DieRange[] {
	const width = (row: TableRow): number => row.weight ?? 1;
	if (old.every((range, i) => i === 0 || range.start === old[i - 1].end + 1)) {
		let next = old[0].start;
		return edited.map(({ row }) => {
			const start = next;
			next += width(row);
			return { start, end: next - 1 };
		});
	}

	const kept = edited.map(({ row, source }) => (source !== null && width(row) === width(oldRows[source]) ? old[source] : null));
	const taken = kept.filter((range): range is DieRange => range !== null);
	let previousEnd = old[0].start - 1;
	return kept.map((range, i) => {
		const { row, source } = edited[i];
		let start = source === null ? previousEnd + 1 : old[source].start;
		const isTaken = taken.some((other) => start <= other.end && start + width(row) > other.start);
		if (range === null && isTaken) start = Math.max(...taken.map((other) => other.end)) + 1;
		const placed = range ?? { start, end: start + width(row) - 1 };
		if (range === null) taken.push(placed);
		previousEnd = placed.end;
		return placed;
	});
}

interface OldRows {
	rows: readonly TableRow[];
	/** The line each row was read from. */
	lines: readonly string[];
}

/** Render the edited rows as lines of the existing die table. Null when a
 * row's weight is 0, which no die range can say. */
function dieTableLines(old: OldRows, edited: readonly EditedRow[]): string[] | null {
	if (edited.some(({ row }) => row.weight === 0)) return null;
	const oldCells = old.lines.map(splitTableRow);
	const oldRanges = parseRanges(oldCells.map((cells) => cells[0])) ?? [];
	const columns = Math.max(...oldCells.map((cells) => cells.length)) - 1;
	const pad = oldCells.some((cells) => /^0\d/.test(cells[0])) ? 2 : 0;
	const hundred = oldCells.some((cells, i) => oldRanges[i].end === 100 && !cells[0].endsWith("100")) ? "00" : "100";
	const die = (value: number): string => (value === 100 ? hundred : String(value).padStart(pad, "0"));
	// "00" is 100 on its own and at the end of a range, but 0 at its start.
	const rangeOf = (start: number, end: number): string =>
		end > start ? `${start === 100 ? "100" : die(start)}-${die(end)}` : die(start);

	return dieRanges(oldRanges, old.rows, edited).map(({ start, end }, i) => {
		const { row, source } = edited[i];
		const sameRange = source !== null && oldRanges[source].start === start && oldRanges[source].end === end;
		const sameText = source !== null && row.text === old.rows[source].text;
		if (sameRange && sameText) return old.lines[source];
		const range = sameRange ? oldCells[source][0] : rangeOf(start, end);
		const oldText = source === null ? [] : oldCells[source].slice(1);
		const cells = (sameText ? oldText : splitCells(row.text, columns, oldText)).map((cell) => cell.split("|").join("\\|"));
		return `|${[range, ...cells].map((cell) => (cell.length > 0 ? ` ${cell} ` : " ")).join("|")}|`;
	});
}

/** `| d6 | Rumor |` over six numbers says how many there are, so it has to
 * follow when that changes. */
function dieTableHeader(header: string, oldLines: readonly string[], newLines: readonly string[]): string {
	const last = (lines: readonly string[]): number =>
		Math.max(...(parseRanges(lines.map((line) => splitTableRow(line)[0])) ?? []).map((range) => range.end));
	return header.replace(/^(\s*\|?\s*1?d)(\d+)(?=\s*\|)/i, (match, die: string, size: string) =>
		Number(size) === last(oldLines) ? `${die}${last(newLines)}` : match
	);
}

function bulletLines(old: OldRows, edited: readonly EditedRow[]): string[] {
	return edited.map(({ row, source }) => {
		if (source === null) return renderRow(row, "- ");
		return sameRow(row, old.rows[source]) ? old.lines[source] : renderRow(row, `${old.lines[source][0]} `);
	});
}

/**
 * Save edited `rows` into an existing table note's `body`, changing nothing
 * but the lines the rows live on: prose, headings, other lists, a die table's
 * extra columns and unedited rows keep their exact text. A note with no rows
 * yet gets a bullet list at its end. The indented notes under a bullet move and
 * go with it (`notesLost`). Returns null when the note's die table can't hold
 * the rows (see `dieTableLines`).
 */
export function replaceTableRows(body: string, newRows: readonly TableRow[], rowsIn?: RowsIn): string | null {
	const lines = body.split(/\r?\n/);
	const { rows: oldRows, at, dieTable } = locateRows(lines, rowsIn);
	const rows = newRows.map((row) => ({ ...row, text: row.text.trim() })).filter((row) => row.text.length > 0);
	if (sameRows(oldRows.filter((row) => row.text.length > 0), rows)) return body;

	const eol = body.includes("\r\n") ? "\r\n" : "\n";
	if (oldRows.length === 0) {
		const existing = body.replace(/\s+$/, "");
		return `${existing}${existing.length > 0 ? eol + eol : ""}${renderRows(rows, "- ").join(eol)}${eol}`;
	}

	const old = { rows: oldRows, lines: at.map((i) => lines[i]) };
	const edited = pairRows(oldRows, rows, !dieTable);
	const rendered = dieTable ? dieTableLines(old, edited) : bulletLines(old, edited);
	if (rendered === null) return null;

	// Where each new line goes: to the places of the old rows that are still
	// there, in order, or right behind the row it was added after (-1: ahead of
	// the first row).
	const notes = at.map((line) => (dieTable ? [] : notesUnder(lines, line)));
	const places = edited.flatMap(({ source }) => (source === null ? [] : [source])).sort((a, b) => a - b);
	const inPlace = new Map<number, string[]>();
	const added = new Map<number, string[]>();
	let previous = -1;
	rendered.forEach((line, i) => {
		const source = edited[i].source;
		if (source === null) added.set(previous, [...(added.get(previous) ?? []), line]);
		else {
			previous = places[inPlace.size];
			inPlace.set(previous, [line, ...notes[source]]);
		}
	});

	if (dieTable) lines[at[0] - 2] = dieTableHeader(lines[at[0] - 2], old.lines, rendered);
	const out: string[] = [];
	const rowAt = new Map(at.map((line, row) => [line, row]));
	for (let i = 0; i < lines.length; i++) {
		const row = rowAt.get(i);
		if (row === undefined) {
			out.push(lines[i]);
			continue;
		}
		if (row === 0) out.push(...(added.get(-1) ?? []));
		out.push(...(inPlace.get(row) ?? []), ...(added.get(row) ?? []));
		i += notes[row].length;
	}
	return out.join(eol);
}

/** The entries `replaceTableRows` would delete along with indented notes under
 * them, which the table editor doesn't show. */
export function notesLost(body: string, newRows: readonly TableRow[], rowsIn?: RowsIn): string[] {
	const lines = body.split(/\r?\n/);
	const { rows, at, dieTable } = locateRows(lines, rowsIn);
	if (dieTable) return [];
	const kept = new Set(pairRows(rows, newRows, true).map(({ source }) => source));
	return rows.filter((_, i) => !kept.has(i) && notesUnder(lines, at[i]).length > 0).map((row) => row.text);
}

function renderRow(row: TableRow, prefix: string): string {
	const weight = row.weight ?? 1;
	const text = row.text.trim();
	// `!== 1`, not `> 1`: a `0x` row is a deliberately disabled row and
	// must survive an editor round-trip instead of reverting to weight 1.
	// Text that itself starts like a weight ("3x healing potions") spells its
	// weight out, or it would be read back as three of "healing potions".
	return `${prefix}${weight !== 1 || WEIGHT_PREFIX_RE.test(text) ? `${weight}x ` : ""}${text}`;
}

function renderRows(rows: readonly TableRow[], bulletPrefix: string): string[] {
	return rows.filter((row) => row.text.trim().length > 0).map((row) => renderRow(row, bulletPrefix));
}

/** Body of a newly created custom table note: an H1 (the table's display name — purely cosmetic, never parsed
 * back out) plus a bullet list, with a `Nx ` prefix on any row weighted
 * above the uniform default. */
export function renderTableBody(name: string, rows: readonly TableRow[]): string {
	const lines = renderRows(rows, "- ");
	return lines.length > 0 ? `# ${name}\n\n${lines.join("\n")}\n` : `# ${name}\n`;
}

/** The table-editor-modal textarea's plain-line format — no bullet marker,
 * one entry per line, same `Nx ` weight prefix. */
export function parseWeightedLines(text: string): TableRow[] {
	const rows: TableRow[] = [];
	for (const line of text.split("\n")) {
		const raw = line.trim();
		if (raw.length === 0) continue;
		rows.push(parseWeightPrefixedLine(raw));
	}
	return rows;
}

/** Inverse of `parseWeightedLines` — used to pre-fill the editor textarea
 * when opening an existing table note for edit. */
export function renderWeightedLines(rows: readonly TableRow[]): string {
	return renderRows(rows, "").join("\n");
}
