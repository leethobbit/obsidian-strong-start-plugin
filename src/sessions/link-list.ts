// Pure — no `obsidian` import. Plain add/remove/display helpers for the
// wikilink-or-string frontmatter arrays (locations/npcs/monsters) edited by
// the chip editor (src/views/prep/steps/chip-editor.ts).

export function addLink(links: readonly string[], value: string): string[] {
	const trimmed = value.trim();
	if (trimmed.length === 0) return [...links];
	if (links.includes(trimmed)) return [...links];
	return [...links, trimmed];
}

/** The change that takes `value`, picked from the list as `shown`, out of the
 * list as it is by now. A plain entry can have become the link that
 * `leadsThere` since, so that goes too, unless `shown` has both: then only the
 * plain one was meant. */
export function removeLink(
	shown: readonly string[],
	value: string,
	leadsThere: (link: string) => boolean = () => false
): (links: readonly string[]) => string[] {
	const isItsLink = (link: string): boolean => link !== value && isWikilink(link) && leadsThere(link);
	const hasBoth = shown.some(isItsLink);
	return (links) => links.filter((link) => link !== value && (hasBoth || !isItsLink(link)));
}

/** Add the note called `name` by its `link`: one entry per note. A plain entry
 * of that name becomes the link, and nothing is added if a link that
 * `leadsThere` is in the list already. */
export function addNoteLink(
	links: readonly string[],
	name: string,
	link: string,
	leadsThere: (link: string) => boolean
): string[] {
	const isPlain = (entry: string): boolean => !isWikilink(entry) && nameKey(entry) === nameKey(name);
	if (links.some((entry) => entry === link || (isWikilink(entry) && leadsThere(entry)))) {
		return links.filter((entry) => !isPlain(entry));
	}
	const at = links.findIndex(isPlain);
	return at === -1 ? [...links, link] : links.flatMap((entry, i) => (i === at ? [link] : isPlain(entry) ? [] : [entry]));
}

/** Two names are the same if this is. A phone types a curly apostrophe. */
export function nameKey(name: string): string {
	const key = name.trim().toLowerCase();
	return key.includes("’") ? key.replace(/’/g, "'") : key; // called thousands of times for a search
}

/** Where an entry leads. */
export interface EntryDest {
	path: string;
	/** The heading or block in that note, "" for the note as a whole. */
	part: string;
}

/** Something listed in an earlier session, to add to this one with one tap. */
export interface LinkOffer {
	/** The entry as it is in the earlier session. */
	entry: string;
	name: string;
	/** Null if it has no note. */
	dest: EntryDest | null;
}

/** What `earlier` lists and `current` doesn't, each once. Two entries are the
 * same if they lead to the same place, or by name if either has no note. */
export function linksToOffer(
	earlier: readonly string[],
	current: readonly string[],
	destOf: (entry: string, list: "earlier" | "current") => EntryDest | null
): LinkOffer[] {
	const isSame = (a: LinkOffer, b: LinkOffer): boolean =>
		a.dest && b.dest ? a.dest.path === b.dest.path && a.dest.part === b.dest.part : nameKey(a.name) === nameKey(b.name);
	const read = (entry: string, list: "earlier" | "current"): LinkOffer => ({ entry, name: displayText(entry), dest: destOf(entry, list) });

	const taken = current.map((entry) => read(entry, "current"));
	const offers: LinkOffer[] = [];
	for (const entry of earlier) {
		const offer = read(entry, "earlier");
		if (![...taken, ...offers].some((other) => isSame(other, offer))) offers.push(offer);
	}
	return offers;
}

/** Convert one plain-string chip to a wikilink once its note exists — the
 * "Create note" affordance in the locations/NPCs steps. No-op if the value
 * isn't present. */
export function convertToWikilink(links: readonly string[], plainValue: string, noteLink: string): string[] {
	return links.map((link) => (link === plainValue ? noteLink : link));
}

const WIKILINK_RE = /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/;

export function isWikilink(link: string): boolean {
	return WIKILINK_RE.test(link.trim());
}

/** Strip a wikilink's brackets/alias for display and typeahead matching;
 * plain strings pass through unchanged. */
export function displayText(link: string): string {
	const match = WIKILINK_RE.exec(link.trim());
	if (!match) return link;
	return match[2] ?? match[1];
}

/** What `metadataCache` can look a wikilink up by, likeliest first: the link
 * without its alias, then without a heading as well. In that order, because a
 * note can have a `#` in its name. Plain strings count as links. */
export function linkTargets(link: string): string[] {
	const target = (/^\[\[([^\]|]+)/.exec(link.trim())?.[1] ?? link).trim();
	return [...new Set([target, target.replace(/[#^].*$/, "").trim()])].filter((text) => text.length > 0);
}

/** The heading or block (`#Cellar`) that a link to the note called `noteName`
 * points at, "" if it means the whole note. */
export function linkPart(link: string, noteName: string): string {
	const target = linkTargets(link)[0] ?? "";
	const name = target.slice(target.lastIndexOf("/") + 1);
	return nameKey(name) === nameKey(noteName) ? "" : (/[#^].*$/.exec(target)?.[0] ?? "");
}

/** One token of mixed prose-and-wikilink text: `display` is what to show
 * (alias-aware for links); `target` is the linkpath to resolve, present only
 * on links. */
export interface LinkToken {
	kind: "text" | "link";
	display: string;
	target?: string;
}

const INLINE_WIKILINK_RE = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;

/** Split free text into plain-text and wikilink tokens, in order — run mode's
 * glance rows use this to make `[[…]]` mentions tappable inside otherwise
 * plain entries ("Nightculler — see [[The Lost Throne]]"). A text without
 * links comes back as one text token; an empty string as no tokens. */
export function tokenizeWikilinks(text: string): LinkToken[] {
	const tokens: LinkToken[] = [];
	let last = 0;
	for (const match of text.matchAll(INLINE_WIKILINK_RE)) {
		const index = match.index ?? 0;
		if (index > last) tokens.push({ kind: "text", display: text.slice(last, index) });
		tokens.push({ kind: "link", display: match[2] ?? match[1], target: match[1] });
		last = index + match[0].length;
	}
	if (last < text.length) tokens.push({ kind: "text", display: text.slice(last) });
	return tokens;
}

/** A line with its links shown by name. */
export function shownText(text: string): string {
	return tokenizeWikilinks(text)
		.map((token) => token.display)
		.join("");
}
