// Pure — no `obsidian` import. Lenient reader / strict writer for the pack note
// (SCHEMA.md "Pack"): what a game calls things, and which of its tables the
// steps of the prep board roll on.

import type { LazyCodec } from "../lib/frontmatter";
import { asText, readTextList } from "../lib/lazy-list";
import { readLevel } from "../roster/entity-schema";
import { linkTargets } from "../sessions/link-list";
import { builtInEntry, builtInId } from "./packs";

export interface PackFm {
	/** What the game calls monsters. */
	monstersName?: string;
	/** What it calls a character's level, and how far that goes. */
	levelName?: string;
	maxLevel?: number;
	/** What "Roll an encounter" and "Roll treasure" roll on: the id or name of a
	 * table (`TableRegistry.inPack`). Of several for encounters the GM picks one:
	 * no table is right for characters of every level. */
	encounterTables?: string[];
	treasureTable?: string;
	/** The built-in pack that it was copied from ("built-in:draw-steel"). */
	copyOf?: string;
}

export const STEP_TABLES = ["encounterTables", "treasureTable"] as const;
export type StepTable = (typeof STEP_TABLES)[number];

export function readPackFm(fm: unknown): PackFm | null {
	if (typeof fm !== "object" || fm === null) return null;
	const source = fm as Record<string, unknown>;
	return {
		monstersName: readName(source.monstersName),
		levelName: readName(source.levelName),
		maxLevel: readLevel(source.maxLevel) || undefined, // up to 0 says nothing
		encounterTables: readTables(source.encounterTables),
		treasureTable: readTable(source.treasureTable),
		copyOf: readCopyOf(source.copyOf),
	};
}

/** Undefined if there are none, as for the other fields. */
function readTables(value: unknown): string[] | undefined {
	const names = readTextList(value).flatMap((text) => readTable(text) ?? []);
	return names.length > 0 ? names : undefined;
}

function readCopyOf(value: unknown): string | undefined {
	const id = builtInId(asText(value) ?? "");
	return id === undefined ? undefined : builtInEntry(id);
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
		encounterTables: model.encounterTables ?? [],
		treasureTable: model.treasureTable ?? "",
		copyOf: model.copyOf ?? "",
	};
}

export const PACK_CODEC: LazyCodec<PackFm> = { type: "pack", read: readPackFm, write: writePackFm };
