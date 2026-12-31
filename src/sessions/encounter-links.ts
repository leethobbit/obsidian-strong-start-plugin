// Pure — no `obsidian` import. Finds the monsters in the text of a rolled
// encounter: "Demons: 4 vicisitators, 2 izyaks and a chuul in a flooded cavern".
import { nameKey } from "./link-list";
import { monsterCalled, monstersAmong, type MonsterSource, type NoteChoice, type Notes } from "./note-choice";

/** What a table gave. The GM can edit it before adding it to the session. */
export interface Encounter {
	text: string;
	/** Undefined if the pack that the table is in doesn't say. */
	source: MonsterSource | undefined;
}

/** `text`, which the GM made of `encounter`, with a link for each monster of the
 * encounter that only one note can be. What the GM added stays as it was typed. */
export function linkEncounter(
	text: string,
	{ text: rolled, source }: Encounter,
	notes: Notes,
	linkTo: (monster: NoteChoice, shownAs: string) => string | null
): string {
	const monsters = monstersAmong(notes, source?.game);
	const find = (name: string, isCounted: boolean, whole: string): NoteChoice | null =>
		monsterCalled(monsters, name, source?.book, isCounted || name === whole.trim());
	const meant = new Set<string>();
	linkMonsters(rolled, (name, isCounted) => {
		const monster = find(name, isCounted, rolled);
		if (monster) meant.add(monster.path);
		return monster && name;
	});
	return linkMonsters(text, (name, isCounted) => {
		const monster = find(name, isCounted, text);
		return monster && meant.has(monster.path) ? linkTo(monster, name) : null;
	});
}

/** Whether `text` is only a name, for one of the encounter's monsters: one that leads
 * to it ("Ghost" for "2 ghosts"), or what the encounter calls it, or could. */
export function isNameIn(encounter: Encounter, text: string, notes: Notes): boolean {
	let isIn = linkEncounter(text, encounter, notes, () => "") === "";
	linkMonsters(encounter.text, (name) => {
		isIn ||= nameKey(name) === nameKey(text);
		return null;
	});
	return isIn;
}

/** After one of these comes something else. Links and addresses are left alone. */
const BREAKS_RE = /\[\[[^\]]*\]\]|!?\[[^\]]*\]\([^)]*\)|\w+:\/\/\S+|[,;:!?()*"“”…\n]|\.(?=[\s*"”).]|$)|\s[-–—]\s/g;
const JOINS = new Set(["and", "or", "with", "plus", "&", "+"]);
/** Where a name can end, ahead of a place, say. Names have such words too, so the
 * longest one counts. */
const PREPOSITIONS = new Set(["in", "at", "on", "near", "by", "from", "under", "inside", "outside", "who", "that"]);
const COUNT_RE = /^(?:an?|the|some|several|dozen|one|two|three|four|five|six|seven|eight|nine|ten|twelve|\d[\dd+–-]*x?|[x×])$/i;
/** Behind the name: "wolf x2". */
const TIMES_RE = /^[x×]\d*$/i;
const GROUP_RE = /^(?:suits?|pairs?|packs?|groups?|bands?)$/i;

interface Word {
	text: string;
	start: number;
	end: number;
}

/** `text` with what `linkFor` makes of each name in it that could be a monster's, as
 * it is written there ("goblin warriors"). Null leaves it alone. `isCounted`: there
 * is a number or an article with it. */
export function linkMonsters(text: string, linkFor: (name: string, isCounted: boolean) => string | null): string {
	let linked = "";
	let done = 0;
	const link = ({ start }: Word, { end }: Word, isCounted: boolean): boolean => {
		const found = linkFor(text.slice(start, end), isCounted);
		if (found === null) return false;
		linked += text.slice(done, start) + found;
		done = end;
		return true;
	};
	for (const { words, isStart } of partsOf(text)) {
		let at = isStart ? 0 : joinFrom(words, 0) + 1;
		let isPlace = false; // "at the Lion and Unicorn"
		while (at < words.length) {
			const end: number | null = isPlace && !COUNT_RE.test(words[at].text) ? null : linkAt(words, at, link);
			const join = joinFrom(words, end ?? at);
			const hasPlace: boolean = words.slice(end ?? at, join).some((word) => PREPOSITIONS.has(word.text.toLowerCase()));
			isPlace = hasPlace || (isPlace && end === null);
			at = join + 1;
		}
	}
	return linked + text.slice(done);
}

/** Without a label ahead of the monsters ("Demons:"). */
function partsOf(text: string): Array<{ words: Word[]; isStart: boolean }> {
	const parts: Array<{ words: Word[]; isStart: boolean }> = [];
	let start = 0;
	let isStart = true;
	const add = (end: number): void => {
		const words = [...text.slice(start, end).matchAll(/\S+/g)].map((match) => {
			const at = start + match.index;
			return { text: match[0], start: at, end: at + match[0].length };
		});
		parts.push({ words, isStart });
	};
	for (const match of text.matchAll(BREAKS_RE)) {
		if (match[0] !== ":") add(match.index);
		start = match.index + match[0].length;
		isStart = match[0].length === 1 || /^\s/.test(match[0]);
	}
	add(text.length);
	return parts;
}

/** Links the longest name at `at`: with its article ("The Nameless"), else behind
 * the count, else behind "suits of". Returns where it ends, null if there is none. */
function linkAt(words: readonly Word[], at: number, link: (first: Word, last: Word, isCounted: boolean) => boolean): number | null {
	const starts = [at];
	let next = at;
	while (COUNT_RE.test(words[next]?.text ?? "")) starts.push(++next);
	if (GROUP_RE.test(words[next]?.text ?? "") && words[next + 1]?.text === "of") starts.push(next + 2);
	for (const from of starts) {
		for (let end = words.length; end > from; end--) {
			const after = words[end]?.text.toLowerCase() ?? "";
			const isTimes = TIMES_RE.test(after);
			const canEnd = end === words.length || isTimes || JOINS.has(after) || PREPOSITIONS.has(after);
			if (canEnd && link(words[from], words[end - 1], starts.length > 1 || isTimes)) return end;
		}
	}
	return null;
}

/** The place of the next "and", or the end. */
function joinFrom(words: readonly Word[], from: number): number {
	const join = words.findIndex(({ text }, i) => i >= from && JOINS.has(text.toLowerCase()));
	return join === -1 ? words.length : join;
}
