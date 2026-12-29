// Filtering a list by what is typed. No `obsidian` import.

const COMBINING_MARKS = /\p{M}/gu;

function plain(text: string): string {
	return text.normalize("NFD").replace(COMBINING_MARKS, "").toLowerCase();
}

/** Whether `query` is all of `name`, whatever the case and the accents. */
export function isNamed(query: string, name: string): boolean {
	return plain(query).trim() === plain(name).trim();
}

/** Whether `query` is part of a table's id, typed as one: with a dash in it, or
 * in braces. Without either it is a word, and ids say little that names don't. */
export function matchesId(query: string, id: string): boolean {
	const typed = plain(query).trim();
	const wanted = typed.replace(/[{}]/g, "").trim();
	return wanted.length > 0 && (wanted !== typed || wanted.includes("-")) && plain(id).includes(wanted);
}

/** Whether every word of `query`, or part of a word, is somewhere in `text`,
 * whatever the case, the accents and the order. */
export function matchesSearch(query: string, text: string): boolean {
	const searched = plain(text);
	return plain(query)
		.split(/\s+/)
		.every((word) => searched.includes(word));
}
