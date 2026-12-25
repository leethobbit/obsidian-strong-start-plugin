// Pure — no `obsidian` import. Renders a built monster to readable markdown:
// the note's `## Stat block` section content and the freshly-seeded body.
// The note stays useful without the plugin installed — the stat block is
// plain markdown, no plugin-side rendering required.

import { ABILITY_NAMES } from "../content/monster-builder";
import { crLabel, deriveMonster, statsForCr, type DerivedMonster } from "./monster-build";
import type { MonsterBuildFields } from "./monster-schema";

const STAT_BLOCK_HEADING = "Stat block";
const NOTES_HEADING = "Notes";

export function monsterStatBlockMarkdown(derived: DerivedMonster): string {
	const { build } = derived;
	const lines: string[] = [];
	if (build.flavor) lines.push(`*${build.flavor}*`, "");
	const table = statsForCr(build.cr);
	const hpRange = table ? ` (range ${table.hpMin}–${table.hpMax})` : "";
	lines.push(`**Armor Class** ${build.ac} · **Hit Points** ${build.hp}${hpRange} · **CR** ${crLabel(build.cr)}`);
	const attackNoun = derived.effectiveAttacks === 1 ? "attack" : "attacks";
	const dice = build.damageDice ? ` (${build.damageDice})` : "";
	const types = build.damageTypes ? ` ${build.damageTypes}` : "";
	if (derived.effectiveAttacks > 0) {
		lines.push(
			`**Attacks** ${derived.effectiveAttacks} ${attackNoun}, +${build.profBonus} to hit, ${build.damagePerAttack}${dice}${types} damage each — ${derived.damagePerRound} damage per round`
		);
	} else {
		lines.push(`**Attacks** none — this creature's features carry its whole damage budget`);
	}
	lines.push(`**Save DC** ${build.dc}`);
	if (build.abilities.length > 0) {
		const names = build.abilities.map((ability) => ABILITY_NAMES[ability]).join(", ");
		lines.push(`**Proficient** ${names} +${build.profBonus}`);
	}
	for (const feature of derived.featureLines) {
		const damage = feature.damage !== undefined ? ` About ${feature.damage} damage.` : "";
		lines.push("", `***${feature.name}.*** ${feature.text}${damage}`);
	}
	for (const id of derived.unknownFeatures) {
		lines.push("", `***${id}.***`);
	}
	return lines.join("\n");
}

const ARMOR_CLASS = /(\*\*Armor Class:?\*\*:? )(\d+)/i;
/** With the dice the average came from, which no longer fit another one. */
const HIT_POINTS = /(\*\*Hit Points:?\*\*:? )(\d+)( \(\d+d\d+[^)]*\))?/i;

/**
 * The note's stat block after the monster's fields changed from `before` to
 * `after`. One that is as the builder wrote it is written again. In any other
 * (a preset's, or one the GM worked on) only armor class and hit points are
 * replaced; `isBehind` tells that something else in it had to change too.
 */
export function retuneStatBlock(
	current: string,
	before: MonsterBuildFields,
	after: MonsterBuildFields
): { text: string; isBehind: boolean } {
	const write = (build: MonsterBuildFields): string => monsterStatBlockMarkdown(deriveMonster(build));
	const text = current.replace(/\r\n/g, "\n").trim();
	const written = write(after);
	const isUnchanged = write(before) === written;
	if (isUnchanged || text === written || text.length === 0) return { text: current, isBehind: false };
	if (text === write(before)) return { text: written, isBehind: false };

	const replace = (pattern: RegExp, was: number, now: number, from: string): string =>
		from.replace(pattern, (match, label: string, value: string) =>
			Number(value) === was && was !== now ? `${label}${now}` : match
		);
	const tuned = replace(HIT_POINTS, before.hp, after.hp, replace(ARMOR_CLASS, before.ac, after.ac, current));
	/** Another number than `now`, or the old one in a place we don't know. */
	const isOther = (pattern: RegExp, was: number, now: number): boolean => {
		const found = pattern.exec(tuned);
		if (found) return Number(found[2]) !== now;
		return was !== now && new RegExp(`\\b${was}\\b`).test(tuned);
	};
	const isRestChanged = write({ ...before, ac: after.ac, hp: after.hp }) !== written;
	return { text: tuned, isBehind: isRestChanged || isOther(ARMOR_CLASS, before.ac, after.ac) || isOther(HIT_POINTS, before.hp, after.hp) };
}

/** Fresh note body: a rendered stat block plus an empty freeform notes
 * section. `statBlockOverride` carries a preset's verbatim block instead of
 * the derived rendering. */
export function seededMonsterBody(derived: DerivedMonster, statBlockOverride?: string): string {
	const statBlock = statBlockOverride ?? monsterStatBlockMarkdown(derived);
	return `## ${STAT_BLOCK_HEADING}\n\n${statBlock}\n\n## ${NOTES_HEADING}\n\n`;
}

export { STAT_BLOCK_HEADING as MONSTER_STAT_BLOCK_HEADING, NOTES_HEADING as MONSTER_NOTES_HEADING };
