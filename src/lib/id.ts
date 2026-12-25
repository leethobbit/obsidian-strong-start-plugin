// Pure — no `obsidian` import.

const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";
const ID_LENGTH = 6;

/**
 * Stable machine identity: `<prefix>-` + 6 random base36 characters (e.g.
 * `c-4k2j9x`, `s-8f3k2a`). Display text can be freely reworded afterward —
 * logic must never key off it; ids never change (SCHEMA.md).
 */
export function newId(prefix: string): string {
	let suffix = "";
	for (let i = 0; i < ID_LENGTH; i++) {
		suffix += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
	}
	return `${prefix}-${suffix}`;
}

/** An id for something written by hand without one: the same text always gives
 * the same id. (cyrb53, a 53-bit hash: 11 base36 characters at most.) */
export function textId(prefix: string, text: string): string {
	let a = 0xdeadbeef;
	let b = 0x41c6ce57;
	for (let i = 0; i < text.length; i++) {
		const code = text.charCodeAt(i);
		a = Math.imul(a ^ code, 2654435761);
		b = Math.imul(b ^ code, 1597334677);
	}
	a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
	b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
	return `${prefix}-${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}
