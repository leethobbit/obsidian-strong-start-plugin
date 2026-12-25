// Pure — no `obsidian` import. Three-way merge of one section's text, line by
// line: what its editor was drawn from, what the GM made of it, and what the
// note says by the time it is saved. Without the first there is no telling a
// line the GM deleted from one that another device added.

export interface MergedText {
	text: string;
	/** Both sides rewrote the same line, so both versions are in there. */
	conflict: boolean;
}

/** A line is dropped if either side dropped it, and everything either side
 * wrote is kept: theirs first, then the GM's. */
export function mergeLines(base: string, mine: string, theirs: string): MergedText {
	const lines = toLines(base);
	const m = changesTo(lines, toLines(mine));
	const t = changesTo(lines, toLines(theirs));

	const merged: string[] = [];
	let conflict = false;
	for (let i = 0; i <= lines.length; i++) {
		const added = t.written[i];
		const typed = m.written[i].filter((line) => line.trim().length === 0 || !added.includes(line));
		// Two edits of one line, or two additions in one place. (One side
		// adding a line above one the other side edited is neither.)
		const met = added.length > 0 && typed.some((line) => line.trim().length > 0) && m.kept[i] === t.kept[i];
		if (met && m.kept[i] === false) conflict = true;

		merged.push(...added);
		if (met && !LIST_LINE_RE.test(typed[0])) merged.push("");
		if (met || added.length === 0 || m.kept[i] !== t.kept[i]) merged.push(...typed);
		if (m.kept[i] && t.kept[i]) merged.push(lines[i]);
	}
	return { text: merged.join("\n"), conflict };
}

/** A list item, or something nested under one: needs no blank line above it. */
const LIST_LINE_RE = /^\s*(?:[-*+]|\d+[.)])\s|^\s+\S/;

function toLines(text: string): string[] {
	return text.length === 0 ? [] : text.split("\n");
}

interface Changes {
	/** Per base line: whether it is still there. */
	kept: boolean[];
	/** Per base line, the lines written above it or in its place; one more
	 * entry for what follows the last. */
	written: string[][];
}

function changesTo(base: readonly string[], edited: readonly string[]): Changes {
	const common = commonLines(base, edited);
	const kept = base.map((_, i) => common.has(i));
	const written: string[][] = Array.from({ length: base.length + 1 }, () => []);

	let from = 0;
	let line = 0;
	for (let i = 0; i <= base.length; i++) {
		if (i < base.length && !kept[i]) continue;
		// base[from..i) became edited[line..until): pair them up in order.
		const until = common.get(i) ?? edited.length;
		const lastDropped = Math.max(from, i - 1);
		for (let k = 0; line + k < until; k++) written[i === from ? i : Math.min(from + k, lastDropped)].push(edited[line + k]);
		from = i + 1;
		line = until + 1;
	}
	return { kept, written };
}

/** Which line of `b` each line of `a` is still there as (longest common
 * subsequence; sections are at most a few hundred lines). */
function commonLines(a: readonly string[], b: readonly string[]): Map<number, number> {
	const lengths = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
	for (let i = a.length - 1; i >= 0; i--) {
		for (let j = b.length - 1; j >= 0; j--) {
			lengths[i][j] = a[i] === b[j] ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
		}
	}
	const found = new Map<number, number>();
	for (let i = 0, j = 0; i < a.length && j < b.length; ) {
		if (a[i] === b[j]) found.set(i++, j++);
		else if (lengths[i + 1][j] >= lengths[i][j + 1]) i++;
		else j++;
	}
	return found;
}
