// Pure — no `obsidian` import. Lenient reader / strict writer for the pack note
// (SCHEMA.md "Pack"): what a game calls things, and which of its tables the
// steps of the prep board roll on.

import type { LazyCodec } from "../lib/frontmatter";
import { asText } from "../lib/lazy-list";
import { readLevel } from "../roster/entity-schema";
import { linkTargets } from "../sessions/link-list";

export interface PackFm {
	/** What the game calls monsters. */
	monstersName?: string;
	/** What it calls a character's level, and how far that goes. */
	levelName?: string;
	maxLevel?: number;
	/** What "Roll an encounter" and "Roll treasure" roll on: the id or name of a
	 * table (`TableRegistry.inPack`). */
	encounterTable?: string;
	treasureTable?: string;
}

export const STEP_TABLES = ["encounterTable", "treasureTable"] as const;
export type StepTable = (typeof STEP_TABLES)[number];

export function readPackFm(fm: unknown): PackFm | null {
	if (typeof fm !== "object" || fm === null) return null;
	const source = fm as Record<string, unknown>;
	return {
		monstersName: readName(source.monstersName),
		levelName: readName(source.levelName),
		maxLevel: readLevel(source.maxLevel) || undefined, // up to 0 says nothing
		encounterTable: readTable(source.encounterTable),
		treasureTable: readTable(source.treasureTable),
	};
}

/** On one line, whatever YAML made of it. */
function readName(value: unknown): string | undefined {
	return asText(value)?.replace(/\s+/g, " ").trim() || undefined;
}

/** Also written as in other places: `[[Packs/Dark/Encounters]]`, `{{encounters}}`. */
function readTable(value: unknown): string | undefined {
	const text = readName(value);
	if (text === undefined) return undefined;
	if (/^\{\{.+\}\}$/.test(text)) return text.slice(2, -2).trim() || undefined;
	if (!/^\[\[.+\]\]$/.test(text)) return text;
	const path = linkTargets(text).at(-1) ?? "";
	return path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "") || undefined;
}

export function writePackFm(model: PackFm): Record<string, unknown> {
	return {
		type: "pack",
		monstersName: model.monstersName ?? "",
		levelName: model.levelName ?? "",
		maxLevel: model.maxLevel ?? "",
		encounterTable: model.encounterTable ?? "",
		treasureTable: model.treasureTable ?? "",
	};
}

export const PACK_CODEC: LazyCodec<PackFm> = { type: "pack", read: readPackFm, write: writePackFm };
