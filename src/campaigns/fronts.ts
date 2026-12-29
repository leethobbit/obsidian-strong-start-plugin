// Pure — no `obsidian` import. Parse/render for the `## Fronts` managed body
// section (SCHEMA.md: one `### <Front>` per front — a goal line, `- [ ]` grim
// portents, a doom line). `sections.ts` only knows how to replace a whole H2
// section, so everything below the `## Fronts` heading is this module's
// concern.
//
// Editing an existing section never goes through parse-then-render: the
// `renameFront`/`set*`/`addFront`/`removeFront`/`toggle*` functions change single lines
// of the raw section text, so whatever the parser doesn't model — an intro
// before the first front, tables, notes, spacing — survives untouched.
// `renderFronts` is only for fronts that don't exist in a note yet.

export interface FrontPortent {
	text: string;
	done: boolean;
}

export interface Front {
	name: string;
	/** First non-blank, non-portent, non-doom line under the heading. Empty
	 * string if the front has no goal line yet. */
	goal: string;
	portents: FrontPortent[];
	/** Content of a `**Doom:** ...` line, empty string if absent. */
	doom: string;
	/** Any other non-blank lines in this front's block, in original order —
	 * hand-added prose the parser doesn't have a slot for. */
	extra: string[];
}

const FRONT_HEADING_RE = /^###[ \t]+(.+?)[ \t]*$/;
/** With or without text: the end of a section is trimmed, down to `- [ ]`. */
const TASK_BULLET_RE = /^\s*[-*]\s+\[([ xX])\](?:\s+(.*))?$/;
const DOOM_RE = /^\*\*Doom:\*\*\s*(.*)$/i;
const CHECKBOX_RE = /\[([ xX])\]/;

/** Line numbers of one front's parts within the section. */
interface FrontBlock {
	name: string;
	heading: number;
	goal: number | null;
	portents: number[];
	doom: number | null;
	extra: number[];
	/** First line after the block: the next front's heading, or the end. */
	end: number;
}

function scanFronts(lines: readonly string[]): FrontBlock[] {
	const blocks: FrontBlock[] = [];
	lines.forEach((line, i) => {
		const heading = FRONT_HEADING_RE.exec(line);
		if (heading) {
			blocks.push({ name: heading[1].trim(), heading: i, goal: null, portents: [], doom: null, extra: [], end: lines.length });
			if (blocks.length > 1) blocks[blocks.length - 2].end = i;
			return;
		}
		if (blocks.length === 0 || line.trim().length === 0) return;
		const block = blocks[blocks.length - 1];
		if (TASK_BULLET_RE.test(line)) block.portents.push(i);
		// First doom line wins the slot; a hand-added second one is extra.
		else if (DOOM_RE.test(line.trim())) {
			if (block.doom === null) block.doom = i;
			else block.extra.push(i);
		} else if (block.goal === null) block.goal = i;
		else block.extra.push(i);
	});
	return blocks;
}

/** Parse the raw content of a `## Fronts` section into a model. Fronts with
 * no recognizable content are simply empty (`goal: ""`, no portents) rather
 * than dropped — an empty front card still renders in the Foundation panel. */
export function parseFronts(sectionContent: string): Front[] {
	const lines = sectionContent.split("\n");
	return scanFronts(lines).map((block) => ({
		name: block.name,
		goal: goalOf(lines, block),
		portents: block.portents.map((i) => ({
			text: portentAt(lines, i),
			done: TASK_BULLET_RE.exec(lines[i])?.[1].toLowerCase() === "x",
		})),
		doom: block.doom === null ? "" : (DOOM_RE.exec(lines[block.doom].trim())?.[1].trim() ?? ""),
		extra: block.extra.map((i) => lines[i].trim()),
	}));
}

/** What comes next on a front: the first portent that hasn't come true, or its
 * doom once they all have. */
export function nextPortent(front: Front): { text: string; isDoom: boolean } | null {
	const portents = front.portents.filter((portent) => portent.text.length > 0);
	const next = portents.find((portent) => !portent.done);
	if (next) return { text: next.text, isDoom: false };
	return portents.length > 0 && front.doom.length > 0 ? { text: front.doom, isDoom: true } : null;
}

/** Which front an edit is for: its name and, for fronts sharing a name (by hand,
 * or two called "New front" up to 0.9.0), the goal it shows and where it stood
 * when the card was drawn. */
export interface FrontRef {
	index: number;
	name: string;
	/** Left out if that isn't known. */
	goal?: string;
}

/** A portent as it was shown. */
export interface PortentRef {
	front: FrontRef;
	/** Where it stood among the front's portents. */
	index: number;
	text: string;
}

/** The portent that comes next on each front. A doom isn't one: it has no box
 * to tick. */
export function nextPortents(section: string): PortentRef[] {
	return parseFronts(section).flatMap(({ name, portents }, i) => {
		const index = portents.findIndex((portent) => !portent.done && portent.text.length > 0);
		return index === -1 ? [] : [{ front: { index: i, name }, index, text: portents[index].text }];
	});
}

/** -1 if it is gone, or if others have its name and none is clearly the one:
 * better no edit than one to another front. */
function findFrontIndex(lines: readonly string[], blocks: readonly FrontBlock[], { index, name, goal }: FrontRef): number {
	const named = blocks.flatMap((block, i) => (block.name === name ? [i] : []));
	if (named.length < 2 || goal === undefined) return named.includes(index) ? index : (named[0] ?? -1);
	const alike = named.filter((i) => goalOf(lines, blocks[i]) === goal);
	return alike.length === 1 ? alike[0] : alike.includes(index) ? index : -1;
}

function goalOf(lines: readonly string[], block: FrontBlock): string {
	return block.goal === null ? "" : lines[block.goal].trim();
}

/** Shared shape of the line edits below: find the front, change its lines.
 * Returns null when the front is no longer there, or if `edit` says that what
 * it was to change isn't. */
function editFront(section: string, ref: FrontRef, edit: (lines: string[], block: FrontBlock) => boolean | void): string | null {
	const lines = section.split("\n");
	const blocks = scanFronts(lines);
	const index = findFrontIndex(lines, blocks, ref);
	if (index === -1) return null;
	return edit(lines, blocks[index]) === false ? null : lines.join("\n");
}

function lastOf(...candidates: Array<number | null>): number {
	return Math.max(...candidates.map((i) => i ?? -1));
}

/** The name a cleared name field is stored as — a heading can't be empty. */
export function storedFrontName(value: string): string {
	return value.trim() || "Untitled front";
}

/** What a goal or doom field's text is stored as: on one line, without a
 * marker that would make it a heading, a portent or a doom line instead. */
export function storedFrontLine(value: string): string {
	let text = value.trim();
	for (;;) {
		const next = text.replace(/^(?:#+\s+|[-*]\s+\[[ xX]\](?:\s+|$)|\*\*Doom:\*\*\s*)/i, "");
		if (next === text) return text;
		text = next;
	}
}

export function renameFront(section: string, ref: FrontRef, name: string): string | null {
	return editFront(section, ref, (lines, block) => {
		lines[block.heading] = `### ${storedFrontName(name)}`;
	});
}

/** Change the goal or doom line that reads `from`; an empty `from` adds one,
 * an empty `to` removes it. The line is found by its text, never by being
 * first: once a goal is cleared, the next line of prose is first. A `from`
 * that is gone was changed elsewhere, and both versions stay. Null if that one
 * was to be removed. */
export function setFrontLine(section: string, ref: FrontRef, field: "goal" | "doom", from: string, to: string): string | null {
	return editFront(section, ref, (lines, block) => {
		const textAt = (i: number): string | null =>
			field === "goal" ? lines[i].trim() : (DOOM_RE.exec(lines[i].trim())?.[1].trim() ?? null);
		const slot = block[field];
		const candidates = slot === null ? [] : [slot, ...block.extra];
		const at = from.length === 0 ? undefined : candidates.find((i) => textAt(i) === from);
		const text = storedFrontLine(to);
		const line = field === "doom" ? `**Doom:** ${text}` : text;
		if (at !== undefined) lines.splice(at, 1, ...(text.length > 0 ? [line] : []));
		else if (text.length > 0) {
			// Ahead of any other candidate, so the parser reads this one back.
			const before = field === "goal" ? block.heading + 1 : (slot ?? lastOf(block.heading, block.goal, ...block.portents) + 1);
			lines.splice(before, 0, line);
		} else return from.length === 0 || slot === null;
	});
}

/** Change the portent that reads `from`, the front's `index`th, empty ones not
 * counted; an empty `from` adds one there (`done` says whether it is ticked),
 * an empty `to` removes it. Null if the one to remove was changed elsewhere. */
export function setFrontPortent(
	section: string,
	ref: FrontRef,
	index: number,
	from: string,
	to: string,
	done = false
): string | null {
	return editFront(section, ref, (lines, block) => {
		const text = to.trim();
		const portents = block.portents.filter((i) => portentAt(lines, i).length > 0);
		const at = from.length === 0 ? undefined : findPortent(lines, portents, index, from);
		if (at === undefined) {
			if (text.length === 0) return from.length === 0 || portents.length === 0;
			const before = portents[index] ?? lastOf(block.heading, block.goal, ...block.portents) + 1;
			lines.splice(before, 0, `- [${done ? "x" : " "}] ${text}`);
		} else if (text.length === 0) lines.splice(at, 1);
		else lines[at] = lines[at].slice(0, lines[at].indexOf("]") + 1) + ` ${text}`;
	});
}

function portentAt(lines: readonly string[], i: number): string {
	return TASK_BULLET_RE.exec(lines[i])?.[2]?.trim() ?? "";
}

/** The line of the portent that reads `text`: the `index`th if that is it. */
function findPortent(lines: readonly string[], portents: readonly number[], index: number, text: string): number | undefined {
	const isIt = (i: number | undefined): boolean => i !== undefined && portentAt(lines, i) === text;
	return isIt(portents[index]) ? portents[index] : portents.find(isIt);
}

/** Say whether a portent has come true. Safe to apply twice, unlike the
 * toggles. Null when the front or the portent is no longer there. */
export function setPortentDone(section: string, { front, index, text }: PortentRef, done: boolean): string | null {
	const lines = section.split("\n");
	const blocks = scanFronts(lines);
	// Several can have the same name, and another one can stand in this one's old
	// place by now.
	for (const block of [blocks[front.index], ...blocks]) {
		const at = block?.name === front.name ? findPortent(lines, block.portents, index, text) : undefined;
		if (at === undefined) continue;
		lines[at] = lines[at].replace(CHECKBOX_RE, done ? "[x]" : "[ ]");
		return lines.join("\n");
	}
	return null;
}

/** Flip the portent reading `text` — see `toggleFrontPortent`. Null when the
 * front or the portent is no longer there. */
export function togglePortentByText(section: string, ref: FrontRef, text: string): string | null {
	const fronts = parseFronts(section);
	const lines = section.split("\n");
	const frontIndex = findFrontIndex(lines, scanFronts(lines), ref);
	const portentIndex = fronts[frontIndex]?.portents.findIndex((p) => p.text === text) ?? -1;
	return portentIndex === -1 ? null : toggleFrontPortent(section, frontIndex, portentIndex);
}

/** Add a blank front, with a name that no other one in the note has: an edit
 * finds its front by name. */
export function addFront(section: string): string {
	const existing = section.replace(/\s+$/, "");
	const front = blankFront();
	const taken = new Set(parseFronts(section).map(({ name }) => name));
	for (let n = 2; taken.has(front.name); n++) front.name = `${blankFront().name} ${n}`;
	return existing.length > 0 ? `${existing}\n\n${renderFronts([front])}` : renderFronts([front]);
}

/** Remove the `index`th of the fronts that were `shown`. Null unless it is still
 * there and says the same: another front can have its name and its place by now. */
export function removeFront(section: string, shown: readonly Front[], index: number): string | null {
	const at = indexOfFront(parseFronts(section), shown, index);
	if (at === -1) return null;
	const lines = section.split("\n");
	const block = scanFronts(lines)[at];
	lines.splice(block.heading, block.end - block.heading);
	return lines.join("\n");
}

/** Where the `index`th of the fronts that were `shown` is by now, -1 if it is
 * gone or was changed. Also if one of several that say the same is: it can be
 * that one. */
export function indexOfFront(fronts: readonly Front[], shown: readonly Front[], index: number): number {
	const text = textOf(shown[index]);
	const placesIn = (list: readonly Front[]): number[] => list.flatMap((front, i) => (textOf(front) === text ? [i] : []));
	const now = placesIn(fronts);
	const before = placesIn(shown);
	return now.length < before.length ? -1 : now[before.indexOf(index)];
}

/** What a front says. What is empty doesn't count, nor the order: once its goal
 * is cleared, the next line is the goal. */
function textOf({ name, goal, portents, doom, extra }: Front): string {
	const signs = portents.filter(({ text }) => text.length > 0).map(({ text, done }) => `- [${done ? "x" : " "}] ${text}`);
	const lines = [goal, `**Doom:** ${doom}`, ...extra].map((line) => line.replace(DOOM_RE, "**Doom:** $1").trim());
	return JSON.stringify([name, ...[...signs, ...lines].filter((line) => line.length > 0 && line !== "**Doom:**").sort()]);
}

/** Render new fronts as `## Fronts` section content (campaign creation, "Add
 * front"). Never for saving an edit: it only knows what the model holds. */
export function renderFronts(fronts: readonly Front[]): string {
	const blocks = fronts.map((front) => {
		const lines: string[] = [`### ${storedFrontName(front.name)}`];
		if (front.goal.trim().length > 0) lines.push(front.goal.trim());
		for (const portent of front.portents) {
			if (portent.text.trim().length === 0) continue;
			lines.push(`- [${portent.done ? "x" : " "}] ${portent.text.trim()}`);
		}
		if (front.doom.trim().length > 0) lines.push(`**Doom:** ${front.doom.trim()}`);
		for (const extra of front.extra) {
			if (extra.trim().length > 0) lines.push(extra.trim());
		}
		return lines.join("\n");
	});
	return blocks.join("\n\n");
}

/**
 * Flip exactly one portent's `[ ]`/`[x]` checkbox in place, leaving every
 * other byte of `sectionContent` untouched — including hand-added prose the
 * parser doesn't model, and any front the parser only partially understands.
 * No-ops (returns the input unchanged) if the indices don't resolve to a real
 * checkbox line.
 */
export function toggleFrontPortent(sectionContent: string, frontIndex: number, portentIndex: number): string {
	const lines = sectionContent.split("\n");
	let currentFront = -1;
	let currentPortent = -1;

	for (let i = 0; i < lines.length; i++) {
		if (FRONT_HEADING_RE.test(lines[i])) {
			currentFront++;
			currentPortent = -1;
			continue;
		}
		if (currentFront !== frontIndex) continue;
		if (!TASK_BULLET_RE.test(lines[i])) continue;

		currentPortent++;
		if (currentPortent !== portentIndex) continue;

		lines[i] = lines[i].replace(CHECKBOX_RE, (_match, box: string) => `[${box.trim().length === 0 ? "x" : " "}]`);
		return lines.join("\n");
	}

	return sectionContent;
}

/** Input shape for a front freshly authored in the campaign creation wizard —
 * all portents start unchecked, no hand-added prose yet. */
export interface WizardFrontInput {
	name: string;
	goal: string;
	portents: readonly string[];
	doom: string;
}

export function frontFromWizardInput(input: WizardFrontInput): Front {
	return {
		name: input.name.trim(),
		goal: input.goal.trim(),
		portents: input.portents
			.map((text) => text.trim())
			.filter((text) => text.length > 0)
			.map((text) => ({ text, done: false })),
		doom: input.doom.trim(),
		extra: [],
	};
}

/** A blank front for "Add front" — three empty portent slots, matching the
 * wizard/Foundation's fixed three-portent card shape. */
export function blankFront(): Front {
	return { name: "New front", goal: "", portents: [], doom: "", extra: [] };
}
