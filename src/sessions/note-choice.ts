// Pure — no `obsidian` import. The notes that a prep field offers, and which of
// them a typed name means.
import type { MonsterGame } from "../lib/tool-notes";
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
	/** If it is a monster for sure: a tool's, or one the GM built. */
	game?: MonsterGame;
	/** If another tool made it and named its file (`src/lib/tool-notes.ts`), so
	 * `name` isn't the name of the file. */
	fromTool?: "monster" | "other";
	/** One of the plugin's notes about something else: an NPC, a session. */
	isNoMonster?: boolean;
}

/** Whose monsters an encounter is made of. */
export interface MonsterSource {
	game: MonsterGame;
	/** Of several with one name, the one in this book is meant ("XMM"). */
	book?: string;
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

type Kind = (note: NoteChoice) => boolean;
const TYPED: readonly Kind[] = PRECEDENCE.map((from) => (note) => note.fromTool === from);
const isMonster: Kind = ({ game }) => game !== undefined;

type Index = Map<string, NoteChoice[]>;
const indexes = new WeakMap<readonly NoteChoice[], Index>();
const looseIndexes = new WeakMap<readonly NoteChoice[], Index>();
const fileIndexes = new WeakMap<readonly NoteChoice[], Index>();

function indexed(known: WeakMap<readonly NoteChoice[], Index>, notes: readonly NoteChoice[], keyOf: (note: NoteChoice) => string | null): Index {
	let index = known.get(notes);
	if (!index) {
		index = new Map();
		for (const note of notes) {
			const key = keyOf(note);
			if (key === null) continue;
			const called = index.get(key);
			if (called) called.push(note);
			else index.set(key, [note]);
		}
		known.set(notes, index);
	}
	return index;
}

function byName(notes: readonly NoteChoice[]): Index {
	return indexed(indexes, notes, ({ name }) => nameKey(name));
}

/** The tools' notes only. */
function byLooseName(notes: readonly NoteChoice[]): Index {
	return indexed(looseIndexes, notes, ({ name, fromTool }) => (fromTool ? loose(nameKey(name)) : null));
}

function byFileName(notes: readonly NoteChoice[]): Index {
	return indexed(fileIndexes, notes, ({ path, fromTool }) => (fromTool ? fileKey(path) : null));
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
export function noteCalled(notes: Notes, name: string): NoteChoice | null {
	return onlyOne(candidates(notes, name, TYPED), name);
}

/** The monster among `monstersAmong` that a rolled encounter means by `name`, which
 * can be a plural. If there are several, the one in `book`. This campaign's come
 * first, and an ordinary note only counts if no monster has the name, and not at
 * all without `orNote`: it can be about anything. */
export function monsterCalled(notes: Notes, name: string, book?: string, orNote = true): NoteChoice | null {
	const forms = singulars(name);
	// Every form for a monster first: "mages" could also be more than one "Mag".
	for (const kind of orNote ? [isMonster, (note: NoteChoice) => !isMonster(note)] : [isMonster]) {
		for (const form of forms) {
			const found = candidates(notes, form, [kind]);
			if (found.length === 0) continue;
			const inBook = found.filter((note) => note.book !== undefined && note.book === book);
			return onlyOne(found, form) ?? (inBook.length === 1 ? inBook[0] : null);
		}
	}
	return null;
}

/** Without the notes that are no monsters for sure, or a tool's for another game
 * than `game`: two games can have a medusa. */
export function monstersAmong({ own, all }: Notes, game?: MonsterGame): Notes {
	const isOfGame = (note: NoteChoice): boolean => game === undefined || note.game === undefined || note.game === game;
	return { own, all: all.filter((note) => note.fromTool !== "other" && !note.isNoMonster && isOfGame(note)) };
}

/** The notes of the first of `kinds` that has any of that name. */
function candidates({ own, all }: Notes, name: string, kinds: readonly Kind[]): readonly NoteChoice[] {
	const key = nameKey(name);
	const byKind = (notes: readonly NoteChoice[]): NoteChoice[][] => kinds.map((isOne) => notes.filter(isOne));
	const groups = [notesCalled(own, name), ...byKind(notesCalled(all, name))];
	if (groups.every((notes) => notes.length === 0) && key !== "") {
		groups.push(...byKind(byLooseName(all).get(loose(key)) ?? []));
		if (key.includes("-")) groups.push(byFileName(all).get(key) ?? []);
	}
	return groups.find((notes) => notes.length > 0) ?? [];
}

function onlyOne(found: readonly NoteChoice[], name: string): NoteChoice | null {
	if (found.length < 2) return found[0] ?? null;
	// They can differ in the apostrophe, which `nameKey` takes for the same.
	const typed = name.trim().toLowerCase();
	const [exact, another] = found.filter((note) => note.name.toLowerCase() === typed);
	return exact && !another ? exact : null;
}

/** Whether `text` is the name of several notes that a tool made, and of none that it
 * means first. */
export function isUnclear(notes: Notes, text: string): boolean {
	return noteCalled(notes, text) === null && notes.all.some((note) => note.fromTool && isCalled(note, text));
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
	const isOpen = meant === undefined && found.some(({ choice }) => choice.fromTool && isCalled(choice, query));
	const choices = found.map(({ choice }) => choice);
	return isOpen ? [{ name: query.trim(), path: "" }, ...choices] : choices;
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

const IRREGULAR: Readonly<Record<string, string>> = { djinn: "djinni", efreet: "efreeti", mice: "mouse" };
const ENDINGS: ReadonlyArray<[plural: RegExp, singular: string]> = [
	[/ies$/, "y"],
	[/ves$/, "f"],
	[/ves$/, "fe"],
	[/men$/, "man"],
	[/i$/, "us"],
	[/es$/, ""],
	[/s$/, ""],
];

/** What a note can be called if the text says `name`: "swarms of rats" is "swarm of
 * rats". Most of these aren't words. `name` itself comes last: "erinyes" is one. */
export function singulars(name: string): string[] {
	const key = nameKey(name);
	const [, before, noun, after] = /^(.*?)(\S+)( of .*)?$/.exec(key) ?? ["", "", key, ""];
	const nouns = [IRREGULAR[noun] ?? noun, ...ENDINGS.map(([plural, singular]) => noun.replace(plural, singular))];
	return [...new Set([...nouns.filter((form) => form !== noun).map((form) => `${before}${form}${after ?? ""}`), key])];
}
