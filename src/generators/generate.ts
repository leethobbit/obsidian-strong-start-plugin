// Pure — no `obsidian` import. Rolls a generator, all of it or one line.

import type { TableRegistry } from "../tables/registry";
import { placeholders, rollText, unrollable } from "../tables/roll";
import type { GeneratedLine, GeneratedResult, Generator, GeneratorLine } from "./types";

export function generate(generator: Generator, registry: TableRegistry, rng: () => number): GeneratedResult {
	const lines = linesToRoll(generator, registry).map(
		(line): GeneratedLine => ({ ...line, from: line.text, text: rollText(line.text, registry, rng, generator) })
	);
	return { title: generator.title(lines), lines };
}

/** The result with one line rolled again. */
export function rerollLine(
	generator: Generator,
	result: GeneratedResult,
	index: number,
	registry: TableRegistry,
	rng: () => number
): GeneratedResult {
	const lines = result.lines.map((line, i) => (i === index ? { ...line, text: rollText(line.from, registry, rng, generator) } : line));
	return { title: generator.title(lines), lines };
}

/** A result as its generator is now, whose note can have changed since: a line
 * goes on from the generator's line with its label, unless there are more or
 * fewer of those by now. What was rolled stays. */
export function caughtUp(generator: Generator, result: GeneratedResult): GeneratedResult {
	if (generator.source === "core") return result;
	const lines = result.lines.map((line) => {
		const hasLabel = ({ label }: GeneratorLine): boolean => label === line.label;
		const before = result.lines.filter(hasLabel);
		const now = generator.lines.filter(hasLabel);
		if (now.length !== before.length) return line;
		const { text: from, isName } = now[before.indexOf(line)];
		return { ...line, from, isName };
	});
	// The line that gives the name is new: until it is rolled, the old one does.
	const isUnnamed = generator.lines.some(({ isName }) => isName) && !lines.some(({ isName }) => isName);
	const named = isUnnamed ? lines.map((line, i) => ({ ...line, isName: result.lines[i].isName })) : lines;
	return { title: generator.title(named), lines: named };
}

/** Whether rolling the line again can change it. */
export function canReroll(line: GeneratedLine): boolean {
	return placeholders(line.from).length > 0;
}

/** For the GM: what its lines name that nothing can be rolled for. Empty if
 * there is nothing like that. */
export function missingHint(generator: Generator, registry: TableRegistry): string {
	const missing = new Set(linesToRoll(generator, registry).flatMap((line) => unrollable(line.text, registry, generator)));
	const names = [...missing].map((name) => `{{${name}}}`).join(", ");
	return missing.size > 0 ? `Can't roll ${names}: no such table, or an empty one.` : "";
}

/** A built-in leaves out a line whose table isn't listed here (5e magic items
 * where the 5e tools don't show), unless the GM has a table of their own in its
 * place. What a GM's own generator names is meant. */
function linesToRoll(generator: Generator, registry: TableRegistry): readonly GeneratorLine[] {
	if (generator.source === "user") return generator.lines;
	const listed = new Set(registry.all().map((table) => table.id));
	return generator.lines.filter((line) => placeholders(line.text).every((id) => listed.has(id)));
}
