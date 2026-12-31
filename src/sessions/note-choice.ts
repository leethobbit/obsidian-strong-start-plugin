// Pure — no `obsidian` import. The notes that a prep field offers, and which of
// them a typed name means.
import { nameKey } from "./link-list";

/** A note that can be picked. */
export interface NoteChoice {
	/** What it is shown as and found by. */
	name: string;
	/** "" for the name alone, without a note. */
	path: string;
	/** How strong a monster is: "CR 1/4". */
	level?: string;
	/** The book it is from, in short. */
	book?: string;
	/** If another tool made it and named its file (`src/lib/tool-notes.ts`), so
	 * `name` isn't the name of the file. */
	fromTool?: "monster" | "other";
}

/** Lists that are replaced, never changed: `byName` is kept for each. */
export interface Notes {
	all: readonly NoteChoice[];
	/** This campaign's own among them: a name means one of these first. */
	own: readonly NoteChoice[];
}

/** A tool puts thousands of notes into a vault. The GM's own come first, and its
 * monsters before the abilities, items and rules that are called the same. */
const PRECEDENCE: ReadonlyArray<NoteChoice["fromTool"]> = [undefined, "monster", "other"];

const indexes = new WeakMap<readonly NoteChoice[], Map<string, NoteChoice[]>>();

function byName(notes: readonly NoteChoice[]): Map<string, NoteChoice[]> {
	let index = indexes.get(notes);
	if (!index) {
		index = new Map();
		for (const note of notes) {
			const key = nameKey(note.name);
			const called = index.get(key);
			if (called) called.push(note);
			else index.set(key, [note]);
		}
		indexes.set(notes, index);
	}
	return index;
}

export function notesCalled(notes: readonly NoteChoice[], name: string): readonly NoteChoice[] {
	return byName(notes).get(nameKey(name)) ?? [];
}

function fileKey(path: string): string {
	return nameKey(path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/, ""));
}

/** A name as it is typed in a hurry: "yuan ti", "demon lords aspect". */
function loose(key: string): string {
	return (/['-]/.test(key) ? key.replace(/'/g, "").replace(/-/g, " ") : key).trim();
}

/** Whether `text` is the name of this note. */
export function isCalled({ name, fromTool }: NoteChoice, text: string): boolean {
	const [key, typed] = [nameKey(name), nameKey(text)];
	return key === typed || (fromTool !== undefined && loose(key) === loose(typed));
}

/** The note that a name alone means, null if that could be more than one. A
 * tool's note is also known by its name without dashes and apostrophes, and else
 * by its file's name, if only that can be meant (with a dash in it). */
export function noteCalled({ own, all }: Notes, name: string): NoteChoice | null {
	const key = nameKey(name);
	const byKind = (notes: readonly NoteChoice[]): NoteChoice[][] => PRECEDENCE.map((from) => notes.filter(({ fromTool }) => fromTool === from));
	const groups = [notesCalled(own, name), ...byKind(notesCalled(all, name))];
	if (groups.every((notes) => notes.length === 0) && key !== "") {
		const fromTools = all.filter(({ fromTool }) => fromTool);
		const looseKey = loose(key);
		groups.push(...byKind(fromTools.filter((note) => loose(nameKey(note.name)) === looseKey)));
		if (key.includes("-")) groups.push(fromTools.filter(({ path }) => fileKey(path) === key));
	}
	const candidates = groups.find((notes) => notes.length > 0) ?? [];
	if (candidates.length < 2) return candidates[0] ?? null;
	// They can differ in the apostrophe, which `nameKey` takes for the same.
	const typed = name.trim().toLowerCase();
	const [exact, another] = candidates.filter((note) => note.name.toLowerCase() === typed);
	return exact && !another ? exact : null;
}

/** The notes to offer for what is typed, best first. Enter takes the first, so
 * that is the one that it is the name of, or the name alone if it could be one of
 * several that a tool made: which book is for the GM to say. */
export function rankChoices(notes: Notes, query: string): NoteChoice[] {
	const key = nameKey(query);
	const looseKey = loose(key);
	const meant = noteCalled(notes, query)?.path;
	const own = new Set(notes.own.length < notes.all.length ? notes.own.map(({ path }) => path) : []);

	const match = (text: string, part: string): number =>
		text === part ? 1 : text.startsWith(part) ? 2 : text.includes(part) ? 3 : Infinity;
	const matchOf = ({ path, fromTool }: NoteChoice, name: string): number => {
		const byName = match(name, key);
		if (byName < Infinity || !fromTool || looseKey === "") return byName;
		return 3 + Math.min(match(loose(name), looseKey), match(fileKey(path), key));
	};
	/** "dragon" finds more of a tool's spells and items than dragons. */
	const placeOf = ({ path, fromTool }: NoteChoice): number => (path === meant ? 0 : own.has(path) ? 1 : fromTool === "other" ? 3 : 2);

	const found: Array<{ choice: NoteChoice; name: string; place: number; match: number }> = [];
	for (const [name, called] of byName(notes.all)) {
		for (const choice of called) {
			const match = matchOf(choice, name);
			if (match < Infinity) found.push({ choice, name, place: placeOf(choice), match });
		}
	}
	found.sort((a, b) => {
		const byKind = a.place - b.place || a.match - b.match || PRECEDENCE.indexOf(a.choice.fromTool) - PRECEDENCE.indexOf(b.choice.fromTool);
		if (byKind !== 0 || !a.choice.fromTool) return byKind; // the GM's own stay in the order they came in
		return inOrder(a.name, b.name) || byNumber.compare(factsOf(a.choice), factsOf(b.choice)) || byNumber.compare(a.choice.path, b.choice.path);
	});
	const isUnclear = meant === undefined && found.some(({ choice }) => choice.fromTool && isCalled(choice, query));
	const choices = found.map(({ choice }) => choice);
	return isUnclear ? [{ name: query.trim(), path: "" }, ...choices] : choices;
}

const byNumber = new Intl.Collator(undefined, { numeric: true });

/** Not a collator's: one letter can find thousands. */
function inOrder(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

function factsOf({ level, book }: NoteChoice): string {
	return [level, book].filter(Boolean).join(" · ");
}

/** What tells the note at `path` from the others called `name`, null if there
 * are none. */
export function tellApart(all: readonly NoteChoice[], name: string, path: string): string | null {
	const called = notesCalled(all, name);
	if (called.length < 2) return null;
	const self = called.find((note) => note.path === path);
	const known = self ? factsOf(self) : "";
	const isEnough = known !== "" && !called.some((note) => note !== self && factsOf(note) === known);
	return isEnough ? known : [known, path.replace(/\.md$/, "")].filter(Boolean).join(" · ");
}
