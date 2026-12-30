// Pure — no `obsidian` import. What a generator is, the built-in ones and the
// GM's own alike (SCHEMA.md "Generator"): a list of lines, all of them rolled
// for one result. And the forms a result is copied, saved and sent in.

import { placeholders } from "../tables/roll";
import type { Makes } from "./generator-schema";

export interface GeneratorLine {
	/** Empty if the line has none. */
	label: string;
	/** What it says, with `{{…}}` for what is rolled, as in a table's entry. */
	text: string;
	/** The result is called what this line says. */
	isName?: boolean;
}

export interface Generator {
	/** Tells the cards apart. A built-in's is stable, never rename it; that of one
	 * of the GM's own is the path of its note. */
	id: string;
	/** Sentence-case card label, or the note's name. */
	label: string;
	/** Lucide icon id, passed to `setIcon`. */
	icon: string;
	source: "core" | "user";
	/** What a result is, for "Save as note" and "Send to prep". */
	makes?: Makes;
	lines: readonly GeneratorLine[];
	/** The heading of a result, and the name of a note made of it. */
	title: (lines: readonly GeneratedLine[]) => string;
	/** Vault path of the note, for one of the GM's own or of a pack. No note is
	 * there for one of a built-in pack (`isBuiltIn` in `tables/packs.ts`). */
	path?: string;
	/** Vault path of the note of the pack it belongs to (`tables/packs.ts`). */
	pack?: string;
}

export interface GeneratedLine extends GeneratorLine {
	/** What `text` was rolled from: the text of the generator's line. */
	from: string;
}

export interface GeneratedResult {
	title: string;
	lines: readonly GeneratedLine[];
}

/** What a line gives to a name. Nothing if something in it couldn't be rolled. */
export function forName(line: GeneratedLine | undefined): string {
	const text = line?.text.trim() ?? "";
	return placeholders(text).length === 0 ? text : "";
}

/** What the thing is called, if one of its lines says so. */
export function nameOf(lines: readonly GeneratedLine[]): string | undefined {
	return forName(lines.find((line) => line.isName)) || undefined;
}

/** "- **Label:** text" bullets, for a note. */
export function bulletsForLines(lines: readonly GeneratedLine[]): string[] {
	return lines.map(({ label, text }) => (label.length > 0 ? `- **${label}:** ${text}` : `- ${text}`));
}

/** A bold title line, then one bullet per line: used by Copy and by every
 * "Save as note". */
export function renderMarkdown(result: GeneratedResult): string {
	return [`**${result.title}**`, ...bulletsForLines(result.lines)].join("\n");
}

/** All of it on one line, as a row or chip in a prep step. */
export function oneLiner(result: GeneratedResult): string {
	return result.lines
		.map((line) => line.text)
		.filter((text) => text.length > 0)
		.join(" — ");
}
