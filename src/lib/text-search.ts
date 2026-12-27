// Filtering a list by what is typed. No `obsidian` import.

const COMBINING_MARKS = /\p{M}/gu;

function plain(text: string): string {
	return text.normalize("NFD").replace(COMBINING_MARKS, "").toLowerCase();
}

/** Whether `query` is all of `name`, whatever the case and the accents. */
export function isNamed(query: string, name: string): boolean {
	return plain(query).trim() === plain(name).trim();
}

/** Whether every word of `query`, or part of a word, is somewhere in `text`,
 * whatever the case, the accents and the order. */
export function matchesSearch(query: string, text: string): boolean {
	const searched = plain(text);
	return plain(query)
		.split(/\s+/)
		.every((word) => searched.includes(word));
}
