// Filtering a list by what is typed. No `obsidian` import.

const COMBINING_MARKS = /\p{M}/gu;

function plain(text: string): string {
	return text.normalize("NFD").replace(COMBINING_MARKS, "").toLowerCase();
}

/** Whether every word of `query`, or part of a word, is somewhere in `text`,
 * whatever the case, the accents and the order. */
export function matchesSearch(query: string, text: string): boolean {
	const searched = plain(text);
	return plain(query)
		.split(/\s+/)
		.every((word) => searched.includes(word));
}
