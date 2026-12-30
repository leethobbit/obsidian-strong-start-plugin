// Pure — no `obsidian` import. A generator from a note of the GM's
// (`type: generator`). The list in its body is read like a table's: each entry is
// a line of the result.

import { renderWeightedLines } from "../tables/parse-user-table";
import { nameInBraces } from "../tables/roll";
import type { RollTable, TableRow } from "../tables/types";
import type { GeneratorFm, Makes } from "./generator-schema";
import { nameOf, type Generator, type GeneratorLine } from "./types";

const ICONS: Record<Makes, string> = { npc: "user-round", location: "map-pin", quest: "scroll", treasure: "gem" };
/** A copied result has its labels in bold. */
const EMPHASIS_RE = /^(\*{1,3}|_{1,3})(.+?)\1/;
/** Up to the first colon that isn't part of a word ("10:30"), or two as Dataview
 * has them ("Name:: Ann"), with no brackets ahead of it. */
const LABEL_RE = /^((?:[^:：{}[\]]|:(?!:?(?:\s|\{\{|$)))+)(?:::?(?=\s|\{\{|$)|：)\s*(.*)$/;
/** More than anyone means: a slip of the finger ("1000x"). */
const MOST_TIMES = 20;

/** `note`: its name, place and entries, as if it were a table. */
export function ownGenerator(
	{ name, path, pack, rows }: Pick<RollTable, "name" | "path" | "pack" | "rows">,
	{ makes }: GeneratorFm
): Generator {
	return {
		id: path ?? name,
		label: name,
		icon: makes ? ICONS[makes] : "dices",
		source: "user",
		makes,
		lines: withName(rows.flatMap(linesOf), makes),
		title: (lines) => nameOf(lines) ?? name,
		path,
		pack,
	};
}

/** An entry's weight is how often it is rolled: "2x Magic item: {{relics}}". */
function linesOf({ text, weight = 1 }: TableRow): GeneratorLine[] {
	return Array.from({ length: Math.min(weight, MOST_TIMES) }, () => splitLine(text));
}

/** "Weapon: {{weapons}}" */
export function splitLine(text: string): GeneratorLine {
	const match = LABEL_RE.exec(text.replace(EMPHASIS_RE, "$2"));
	return match ? { label: match[1].trim(), text: match[2] } : { label: "", text };
}

/** Marks the line that names the result: the one called "Name", else the first
 * one if the generator makes something that has a name. */
function withName(lines: readonly GeneratorLine[], makes: Makes | undefined): GeneratorLine[] {
	const named = lines.findIndex(({ label }) => label.toLowerCase() === "name");
	const at = named === -1 && makes !== undefined && makes !== "treasure" ? 0 : named;
	return lines.map((line, i) => (i === at ? { ...line, isName: true } : line));
}

/** The line that rolls on a table, as the editor shows it. A colon in the
 * table's name would end the label early. */
export function lineFor(table: Pick<RollTable, "id" | "name">): string {
	const label = table.name.replace(/[:：{}[\]\s]+/g, " ").trim();
	return renderWeightedLines([{ text: `${label.length > 0 ? `${label}: ` : ""}{{${nameInBraces(table)}}}` }]);
}

/** `text` with a line added behind the one the caret is in, or in its place if
 * that is blank. And where the caret goes: to the end of the new line. */
export function addLine(text: string, caret: number, line: string): { text: string; caret: number } {
	const start = text.slice(0, caret).lastIndexOf("\n") + 1;
	const next = text.indexOf("\n", caret);
	const end = next === -1 ? text.length : next;
	const isBlank = text.slice(start, end).trim().length === 0;
	const before = isBlank ? text.slice(0, start) : `${text.slice(0, end)}\n`;
	return { text: before + line + text.slice(end), caret: before.length + line.length };
}
