// Pure — no `obsidian` import. The notes that other tools put into a vault:
// TTRPG Convert CLI (5e) and Draw Steel Elements. Only read, never changed.

/** A note that a tool made. Its file has a name for computers
 * (`goblin-warrior-xmm.md`). */
export interface ToolNote {
	/** What the game calls it, unless the GM gave the file a name. */
	name: string;
	isRenamed: boolean;
	monster?: {
		game: MonsterGame;
		/** "CR 1/4", "Level 3" */
		level?: string;
		/** Short, as the tool has it: "XMM". */
		book?: string;
	};
}

/** The games that the tools have monsters for. */
export type MonsterGame = "5e" | "draw-steel";

type Properties = Record<string, unknown>;

interface Reading {
	name: unknown;
	monster?: ToolNote["monster"];
}

export function readToolNote(fileName: string, frontmatter: unknown): ToolNote | null {
	if (typeof frontmatter !== "object" || frontmatter === null) return null;
	const reading = readConverted(frontmatter as Properties) ?? readElements(frontmatter as Properties);
	if (!reading) return null;
	const { monster } = reading;
	const given = typeof reading.name === "string" ? reading.name.trim() : "";
	const isRenamed = !TOOLS_FILE_NAME.test(fileName) || (monster !== undefined && !hasLettersOf(fileName, given));
	return { name: isRenamed || given === "" ? fileName : given, isRenamed, ...(monster && { monster }) };
}

const TOOLS_FILE_NAME = /^[a-z0-9_-]+$/;

/** What a tool leaves of a monster's name in its file's. (Not of everything's:
 * "Signature Trait: Big!" is in `big.md`.) What becomes of an "ö" depends on the
 * computer's language, so such a name tells nothing. */
function hasLettersOf(fileName: string, name: string): boolean {
	const letters = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, "");
	return !/^[ -~]*$/.test(name) || letters(fileName).includes(letters(name));
}

const MONSTER_STYLE = "json5e-monster";

/** The GM can replace its templates, so a monster is told by its style or by its
 * tag, and can choose a prefix for all of its tags. */
function readConverted({ cssclasses, cssclass, tags, aliases }: Properties): Reading | null {
	const styles = words(cssclasses ?? cssclass).filter((word) => word.startsWith("json5e-"));
	const name = texts(aliases).find((alias) => alias.trim() !== "");
	const isStyled = styles.length > 0;
	if (isStyled && !styles.includes(MONSTER_STYLE)) return { name };

	const tagged = words(tags);
	const rating = restOf(tagged, "monster/cr/");
	if (!isStyled && rating === undefined) return null;
	return {
		name,
		monster: {
			game: "5e",
			level: rating && /^\d+(-\d+)?$/.test(rating) ? `CR ${rating.replace("-", "/")}` : undefined,
			book: restOf(tagged, "compendium/src/")?.split("/")[1]?.toUpperCase(),
		},
	};
}

/** What follows `start` in the first tag that has it, after a prefix or not. */
function restOf(tags: readonly string[], start: string): string | undefined {
	for (const tag of tags) {
		const at = tag.indexOf(start);
		if (at === 0 || (at > 0 && tag[at - 1] === "/")) return tag.slice(at + start.length);
	}
	return undefined;
}

/** `scc` is the game's own id of what the note is about. */
function readElements({ scc, type, item_name: name, level }: Properties): Reading | null {
	if (typeof scc !== "string") return null;
	if (type !== "statblock") return { name };
	const hasLevel = typeof level === "number" || (typeof level === "string" && level.trim() !== "");
	return { name, monster: { game: "draw-steel", level: hasLevel ? `Level ${level}` : undefined, book: undefined } };
}

/** A property that is a list, or a single text in its place. */
function texts(value: unknown): string[] {
	if (typeof value === "string") return [value];
	return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/** The same for one that can't have spaces in it. */
function words(value: unknown): string[] {
	return typeof value === "string" ? value.split(/[\s,]+/) : texts(value);
}
