// Pure — no `obsidian` import.

// OS-invalid characters plus the four Obsidian link-syntax characters
// (`# ^ [ ]`): a note named "Adventure #2" produces `[[Adventure #2]]` joins
// that Obsidian's own link parser reads as linkpath "Adventure " + subpath
// "#2", breaking rename-updates and the graph.
const INVALID_FILENAME_CHARS = /[\\/:*?"<>|#^[\]]/g;

// Windows reserved device names — a bare "CON.md" is uncreatable/unopenable
// on Windows regardless of extension.
const RESERVED_BASENAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/**
 * Strip characters that are invalid in filenames on any OS (or inside
 * Obsidian wikilinks) and collapse whitespace, but otherwise preserve the
 * user's casing/spacing. This is what produces on-disk campaign/session note
 * names ("Greenhollow.md") — it is deliberately not a URL-style slug.
 */
export function toSafeFilename(name: string): string {
	const cleaned = name
		.replace(INVALID_FILENAME_CHARS, "")
		.trim()
		.replace(/\s+/g, " ")
		// Windows rejects trailing dots (and dot-only names collapse to ""), and
		// Obsidian doesn't show a file whose name starts with one.
		.replace(/^[.\s]+|[.\s]+$/g, "");
	if (cleaned.length === 0) return "Untitled";
	return RESERVED_BASENAMES.test(cleaned) ? `${cleaned} note` : cleaned;
}

/** The name for a note about `text`, which can be a whole sentence: that is
 * longer than some systems let a file's name be. */
export function noteNameFor(text: string, max = 80): string {
	const name = toSafeFilename(text);
	if (name.length <= max) return name;
	const lastSpace = name.lastIndexOf(" ", max);
	// Without a space: not through the middle of an emoji.
	return toSafeFilename(name.slice(0, lastSpace > 0 ? lastSpace : max).replace(/[\uD800-\uDBFF]$/, ""));
}

/**
 * Lowercase, dash-separated slug — a custom table's default `tableId`
 * (SCHEMA.md). Letters of every alphabet count, in the form Windows and Linux
 * store them (macOS can take "é" apart).
 */
export function slugify(name: string): string {
	return slugOf(name, /[^\p{L}\p{M}\p{N}]+/gu) || "untitled";
}

/** What `slugify` made of a name up to 0.7.0, when only a-z and digits
 * counted; "" if nothing was left. Tables can still refer to others by it. */
export function asciiSlug(name: string): string {
	return slugOf(name, /[^a-z0-9]+/g);
}

function slugOf(name: string, separators: RegExp): string {
	return name
		.normalize("NFC")
		// Invisible, and only about how the emoji before it is drawn.
		.replace(/[\uFE0E\uFE0F]/g, "")
		.trim()
		.toLowerCase()
		.replace(INVALID_FILENAME_CHARS, "")
		.replace(separators, "-")
		.replace(/^-+|-+$/g, "");
}
