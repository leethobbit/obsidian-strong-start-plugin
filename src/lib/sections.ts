// Pure — no `obsidian` import. Managed H2 body sections: parse / replace-one /
// heal. Lenient: case-insensitive heading match, tolerates user headings and
// reordering, and never touches a byte outside the section being replaced.
//
// `sectionContent` always hands back "\n" line endings and `replaceSection`
// writes the note's own style back, so section parsers never see "\r\n" from
// a note edited outside Obsidian.

interface NoteKind {
	/** The H2 sections a note is created with, in order. */
	scaffold: readonly string[];
	/** Those the plugin adds the first time they are needed. */
	later: readonly string[];
}

const NOTE_KINDS: readonly NoteKind[] = [
	{ scaffold: ["Campaign pitch", "Six truths", "Fronts", "House rules"], later: [] },
	{ scaffold: ["Strong start", "Scenes", "Rewards", "Notes", "Log"], later: ["Recap", "Stars and wishes"] },
	{ scaffold: ["Expectations", "Logistics"], later: [] },
	{ scaffold: ["Stat block", "Notes"], later: [] },
	{ scaffold: ["Aspects"], later: [] },
	{ scaffold: ["Generator notes"], later: [] },
];

/** Every H2 the plugin itself scaffolds, reads or writes. */
export const MANAGED_HEADINGS: readonly string[] = NOTE_KINDS.flatMap((kind) => [...kind.scaffold, ...kind.later]);

const KIND_KEYS: readonly NoteKind[] = NOTE_KINDS.map((kind) => ({
	scaffold: kind.scaffold.map((h) => h.toLowerCase()),
	later: kind.later.map((h) => h.toLowerCase()),
}));
const keysOf = (kind: NoteKind): string[] => [...kind.scaffold, ...kind.later];
const MANAGED_KEYS: ReadonlySet<string> = new Set(KIND_KEYS.flatMap(keysOf));
/** Headings that tell what kind of note this is: "Notes" alone doesn't. */
const TELLTALE_KEYS: ReadonlySet<string> = new Set(
	Array.from(MANAGED_KEYS).filter((key) => KIND_KEYS.filter((kind) => keysOf(kind).includes(key)).length === 1)
);

export interface Section {
	/** Heading text as written, trimmed (original casing preserved). */
	heading: string;
	/** The exact "## ..." line as it appears in the body. */
	headingLine: string;
	/** Everything after the heading line up to (not including) the next H2. */
	content: string;
	/** Byte offsets of this section's full span (heading + content) in `body`. */
	start: number;
	end: number;
}

// `##` followed by whitespace, not `###+` — multiline so `^`/`$` bind per line.
const HEADING_RE = /^##[ \t]+(\S.*?)[ \t]*$/gm;
const HEADING_LINE_RE = /^##[ \t]+(\S.*?)[ \t]*$/;

// A fence line is up to 3 leading spaces then 3+ of the same backtick/tilde
// (CommonMark's indented-code-block cutoff is 4 spaces, so 4+ never fences).
const FENCE_LINE_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

interface Fence {
	marker: string;
	/** Whatever follows the marker — only an opener may carry any. */
	info: string;
}

function parseFence(line: string): Fence | null {
	const match = FENCE_LINE_RE.exec(line);
	return match ? { marker: match[1], info: match[2].trim() } : null;
}

/** The opening fence on this line, if it is one. Backticks can't appear in a
 * backtick fence's info string: "```boom``` goes the door" is inline code. */
function fenceOpener(line: string): string | null {
	const fence = parseFence(line);
	if (!fence || (fence.marker[0] === "`" && fence.info.includes("`"))) return null;
	return fence.marker;
}

function closesFence(line: string, opener: string): boolean {
	const fence = parseFence(line);
	return fence !== null && fence.info.length === 0 && fence.marker[0] === opener[0] && fence.marker.length >= opener.length;
}

function managedHeadingKey(line: string): string | null {
	const key = HEADING_LINE_RE.exec(line)?.[1].toLowerCase();
	return key !== undefined && MANAGED_KEYS.has(key) ? key : null;
}

// A fence can also open on the first line of a list item ("- ```").
const LIST_FENCE_RE = /^ {0,3}(?:[-*+]|\d{1,9}[.)])[ \t]+((?:`{3,}|~{3,}).*)$/;

/** `lines` with every fence inside a list item blanked out. Such a fence ends
 * with its item at the latest, so it never hides a heading, but its closing
 * line looks like the opener of a top-level one. */
function withoutListFences(lines: readonly string[]): string[] {
	let topLevel: string | null = null;
	let inItem: string | null = null;
	return lines.map((line) => {
		if (inItem !== null && /^\S/.test(line)) inItem = null;
		if (inItem !== null) {
			if (closesFence(line.trim(), inItem)) inItem = null;
			return "";
		}
		if (topLevel !== null) {
			if (closesFence(line, topLevel)) topLevel = null;
			return line;
		}
		inItem = fenceOpener(LIST_FENCE_RE.exec(line)?.[1] ?? "");
		if (inItem !== null) return "";
		topLevel = fenceOpener(line);
		return line;
	});
}

/** `lines` with `%%` comments and code blocks at the left margin blanked out: a
 * bullet in there isn't an item of the list around it. */
export function withoutHiddenBlocks(lines: readonly string[]): string[] {
	let fence: string | null = null;
	let isComment = false;
	return lines.map((line, i) => {
		if (fence !== null) {
			if (closesFence(line, fence)) fence = null;
			return "";
		}
		const hasOddMark = opensOrClosesComment(line);
		if (isComment) {
			isComment = !hasOddMark;
			return "";
		}
		// One that isn't closed in this section hides nothing.
		isComment = hasOddMark && lines.slice(i + 1).some(opensOrClosesComment);
		if (isComment && line.trimStart().startsWith("%%")) return "";
		if (/^\s/.test(line)) return line;
		fence = fenceOpener(line);
		return fence === null ? line : "";
	});
}

/** An odd number of marks: the others are pairs. */
function opensOrClosesComment(line: string): boolean {
	return line.split("%%").length % 2 === 0;
}

/** Whether pairing fences the CommonMark way leaves the last one open, i.e.
 * the note has a stray opener somewhere. */
function hasUnpairedFence(lines: readonly string[]): boolean {
	let opener: string | null = null;
	for (const line of lines) {
		if (opener === null) opener = fenceOpener(line);
		else if (closesFence(line, opener)) opener = null;
	}
	return opener !== null;
}

/** Whether a scaffolded section found between `before` and `after` is where
 * notes of this kind have it. "Notes" and "Log" go either way round: notes
 * from before "Notes" was scaffolded got it at the end. */
function isInOrder(
	scaffold: readonly string[],
	key: string,
	before: ReadonlyArray<string | null>,
	after: ReadonlyArray<string | null>
): boolean {
	const rank = (k: string | null): number => (k === null ? -1 : scaffold.indexOf(k === "log" ? "notes" : k));
	return before.every((k) => rank(k) <= rank(key)) && after.every((k) => rank(k) === -1 || rank(k) >= rank(key));
}

/**
 * Byte spans `[start, end)` in `body` covered by fenced code blocks, so
 * `parseSections` can ignore `##` lines that only look like headings inside
 * a fence.
 *
 * A stray opener hides nothing. By CommonMark it would swallow the rest of the
 * note (or everything up to a fence in some later section), and a write to the
 * section holding it would then delete all of that. An opener is stray when it
 * never closes, or when the block it would form hides a real section — see
 * `hidesRealSection`.
 */
function findFenceSpans(body: string): Array<{ start: number; end: number }> {
	const lines = body.split("\n").map((line) => line.replace(/\r$/, ""));
	const offsets: number[] = [];
	let offset = 0;
	for (const line of body.split("\n")) {
		offsets.push(offset);
		offset += line.length + 1;
	}

	const managed = lines.map(managedHeadingKey);
	const fenceLines = withoutListFences(lines);
	const unpaired = hasUnpairedFence(fenceLines);

	/** A managed heading inside the block is a real section, not sample code,
	 * when it is the note's only copy, this is the kind of note that has one,
	 * and either the fences look wrong or it is a scaffolded section in its
	 * usual place. (One that is only added later may simply not exist yet.) */
	const hidesRealSection = (from: number, to: number, opener: string): boolean => {
		const before = managed.slice(0, from);
		const after = managed.slice(to + 1);
		const outside = new Set([...before, ...after].filter((k): k is string => k !== null));
		const looksWrong =
			unpaired ||
			fenceLines.slice(from + 1, to).some((line) => {
				const fence = parseFence(line);
				return fence !== null && fence.info.length > 0 && fence.marker[0] === opener[0] && fence.marker.length >= opener.length;
			});
		return managed.slice(from, to).some((key) => {
			if (key === null || outside.has(key)) return false;
			return KIND_KEYS.some((kind) => {
				const keys = keysOf(kind);
				if (!keys.includes(key)) return false;
				if (outside.size > 0 && !keys.some((k) => outside.has(k) && TELLTALE_KEYS.has(k))) return false;
				return looksWrong || (kind.scaffold.includes(key) && isInOrder(kind.scaffold, key, before, after));
			});
		});
	};

	const spans: Array<{ start: number; end: number }> = [];
	for (let i = 0; i < lines.length; i++) {
		const opener = fenceOpener(fenceLines[i]);
		if (opener === null) continue;
		const close = fenceLines.findIndex((line, j) => j > i && closesFence(line, opener));
		if (close === -1 || hidesRealSection(i, close, opener)) continue;
		spans.push({ start: offsets[i], end: Math.min(offsets[close] + lines[close].length + 1, body.length) });
		i = close;
	}
	return spans;
}

/**
 * Make editor text safe to store inside one section: an H2 typed into prose is
 * demoted to an H3 (as an H2 it would end the section there, and every later
 * save would add another copy of the rest), and a fence left open is closed.
 * Inside a fence only managed headings are demoted. Idempotent, so saving what
 * was read back changes nothing.
 */
function containContent(content: string): string {
	let opener: string | null = null;
	const typed = content.split(/\r?\n/);
	const fenceLines = withoutListFences(typed);
	const lines = typed.map((line, i) => {
		const fenced = opener !== null;
		if (opener === null) opener = fenceOpener(fenceLines[i]);
		else if (closesFence(fenceLines[i], opener)) opener = null;
		const demote = fenced ? managedHeadingKey(line) !== null : HEADING_LINE_RE.test(line);
		return demote ? `#${line}` : line;
	});
	const contained = lines.join("\n").replace(/\s+$/, "");
	return opener === null ? contained : `${contained}\n${opener as string}`;
}

function isFenced(offset: number, spans: Array<{ start: number; end: number }>): boolean {
	return spans.some((s) => offset >= s.start && offset < s.end);
}

function headingKeys(sections: readonly Section[]): string[] {
	return sections.map((s) => s.heading.toLowerCase());
}

export function parseSections(body: string): Section[] {
	const fenceSpans = findFenceSpans(body);
	const matches = Array.from(body.matchAll(HEADING_RE)).filter((m) => !isFenced(m.index ?? 0, fenceSpans));
	const sections: Section[] = [];

	for (let i = 0; i < matches.length; i++) {
		const match = matches[i];
		const start = match.index ?? 0;
		const headingLine = match[0];
		let contentStart = start + headingLine.length;
		if (body[contentStart] === "\r") contentStart++;
		if (body[contentStart] === "\n") contentStart++;
		const end = i + 1 < matches.length ? (matches[i + 1].index ?? body.length) : body.length;

		sections.push({
			heading: match[1].trim(),
			headingLine,
			content: body.slice(contentStart, end),
			start,
			end,
		});
	}

	return sections;
}

/**
 * Replace exactly one section's content, matching `heading` case-insensitively
 * and regardless of position among other (possibly user-authored) headings.
 * Everything outside the target section's span is untouched byte-for-byte.
 * Creates the heading at the end of the body if it isn't present yet, and
 * returns `body` itself when the section already says exactly this.
 *
 * The one write path for managed sections: `newContent` is contained first
 * (`containContent`), and a result that would add, drop or reorder any other
 * heading is refused with an error instead of written.
 */
export function replaceSection(body: string, heading: string, newContent: string): string {
	const sections = parseSections(body);
	const contained = containContent(newContent);
	const key = heading.toLowerCase();
	const idx = headingKeys(sections).indexOf(key);

	let result: string;
	if (idx === -1) {
		const eol = lineEnding(body);
		result = appendSection(body, heading, renderContent(contained, eol), eol);
	} else {
		const target = sections[idx];
		if (sectionContent(body, heading) === contained) return body;
		const eol = lineEnding(body.slice(target.start));
		const gap = idx === sections.length - 1 ? "" : eol;
		const replacement = `${target.headingLine}${eol}${renderContent(contained, eol)}${gap}`;
		result = body.slice(0, target.start) + replacement + body.slice(target.end);
	}

	const expected = headingKeys(sections);
	if (idx === -1) expected.push(key);
	const actual = headingKeys(parseSections(result));
	if (actual.length !== expected.length || actual.some((h, i) => h !== expected[i])) {
		throw new Error(`Refused to write "${heading}": it would have changed another section of the note.`);
	}
	return result;
}

/** `replaceSection` for a panel's own copy of a note: unchanged where the real
 * save is refused (that save tells the GM). */
export function withSection(body: string, heading: string, newContent: string): string {
	try {
		return replaceSection(body, heading, newContent);
	} catch {
		return body;
	}
}

/** The line ending `text` already uses, judged by its first line. */
function lineEnding(text: string): string {
	return /\r?\n/.exec(text)?.[0] ?? "\n";
}

function renderContent(contained: string, eol: string): string {
	return contained.length > 0 ? `${contained.split("\n").join(eol)}${eol}` : "";
}

/** Remove one section — heading line and content — matching `heading`
 * case-insensitively; everything outside its span survives byte-for-byte.
 * No-op when the heading isn't present. Used by run mode's entity focus pane
 * to render a location's body without duplicating the `## Aspects` section it
 * already lifted into the fields block. */
export function removeSection(body: string, heading: string): string {
	const target = parseSections(body).find((s) => s.heading.toLowerCase() === heading.toLowerCase());
	if (!target) return body;
	return body.slice(0, target.start) + body.slice(target.end);
}

/** Append any of `requiredHeadings` that aren't already present (case-insensitive
 * match), each as an empty section, preserving all existing content untouched. */
export function healSections(body: string, requiredHeadings: readonly string[]): string {
	const existing = new Set(parseSections(body).map((s) => s.heading.toLowerCase()));
	let result = body;
	for (const heading of requiredHeadings) {
		if (existing.has(heading.toLowerCase())) continue;
		result = appendSection(result, heading, "", lineEnding(result));
		existing.add(heading.toLowerCase());
	}
	return result;
}

function appendSection(body: string, heading: string, rendered: string, eol: string): string {
	if (body.length === 0) return `## ${heading}${eol}${rendered}`;
	const withNewline = body.endsWith("\n") ? body : `${body}${eol}`;
	const withGap = /\n\r?\n$/.test(withNewline) ? withNewline : `${withNewline}${eol}`;
	return `${withGap}## ${heading}${eol}${rendered}`;
}

/** Build a fresh scaffold body with one empty section per heading, in order —
 * used by note-creation flows (create-campaign, session-files). */
export function buildScaffold(headings: readonly string[]): string {
	return healSections("", headings);
}

/** Convenience: one section's content ("\n" line endings, trailing whitespace
 * trimmed), or "" if the heading isn't present yet. Used by the prep board's step editors to
 * read a section without re-implementing the heading match. */
export function sectionContent(body: string, heading: string): string {
	const match = parseSections(body).find((s) => s.heading.toLowerCase() === heading.toLowerCase());
	return match ? match.content.replace(/\r\n/g, "\n").replace(/\s+$/, "") : "";
}
