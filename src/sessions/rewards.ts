// Pure — no `obsidian` import. The rows under `## Rewards`: `- [ ]` is still to
// be handed out, `- [x]` has been. A plain bullet, from an older version or
// written by hand, doesn't say. It is never brought forward: every reward of an
// old session would come back. Indented lines belong to the reward above them,
// as they do under Scenes.

import { sectionContent, withoutHiddenBlocks } from "../lib/sections";
import {
	appendTaskRows,
	parseRows,
	renderTaskBulletRows,
	stripBullet,
	type ListFormat,
	type TaskParseResult,
	type TaskRef,
	type TaskRow,
} from "./bullet-list";
import { isSameText } from "./scene-carryover";

const BOX_RE = /^\[([ xX])\](?:\s+(.*))?$/;
/** Another mark ("[-]" for cancelled, say) means something of its own, and
 * "* * *" is a line across the page. */
const NO_REWARD_RE = /^\[.\](?:\s|$)|^[-*_\s]+$/;

/** Every row, for an editor that writes them all back. */
export function parseRewards(section: string): TaskParseResult {
	return parseRows(atMargin(section.split("\n")), readReward);
}

function readReward(line: string): TaskRow | null {
	const text = stripBullet(line);
	if (text === null) return null;
	const box = BOX_RE.exec(text);
	return box ? { text: box[2] ?? "", done: box[1] !== " " } : { text, done: false, isPlain: true };
}

/** The lines with the rewards at the left margin, and only what belongs to one
 * indented. The whole list can be, or a part of it: a bullet is a sub-point if
 * it is two columns or more to the right of the reward above it. */
export function atMargin(lines: readonly string[]): string[] {
	let margin: string | null = null;
	return lines.map((line) => {
		const text = line.trimStart();
		if (text.length === 0) return "";
		const indent = line.slice(0, line.length - text.length);
		const row = readReward(line);
		if (margin !== null && columns(indent) > columns(margin) + (row ? 1 : 0)) {
			return line.startsWith(margin) ? line.slice(margin.length) : line;
		}
		// Nothing belongs to an empty bullet.
		margin = row && row.text.length > 0 ? indent : null;
		return text;
	});
}

function columns(indent: string): number {
	return indent.replace(/\t/g, "    ").length;
}

function isReward(row: TaskRow): boolean {
	return !row.isPlain || !NO_REWARD_RE.test(row.text);
}

export const REWARD_LIST: ListFormat = { parse: parseRewards, render: renderTaskBulletRows, getsBox: isReward };

/** The rows that are rewards, whatever else the section holds. */
export function rewardsIn(section: string): TaskRow[] {
	return parseRows(visibleLines(section), readReward).rows.filter(isReward);
}

function visibleLines(section: string): string[] {
	return withoutHiddenBlocks(atMargin(section.split("\n")));
}

/** Say of one of `rewardsIn` in the section as it is now whether it has been
 * handed out. Null leaves that open: a plain bullet gets an empty box, a box
 * that is there stays as it is. Changes that line's box and nothing else.
 * Returns null when the reward isn't there any more. */
export function setRewardDone(section: string, ref: TaskRef, done: boolean | null): string | null {
	const lines = section.split("\n");
	const visible = visibleLines(section);
	let seen = 0;
	for (let i = 0; i < lines.length; i++) {
		const row = /^\s/.test(visible[i]) ? null : readReward(visible[i]);
		if (row === null || row.text !== ref.text || !isReward(row)) continue;
		if (seen++ < ref.nth) continue;
		if (done === null && !row.isPlain) return section;
		lines[i] = lines[i].replace(/^(\s*[-*]\s+)(?:\[[ xX]\]\s+)?/, `$1[${done ? "x" : " "}] `);
		return lines.join("\n");
	}
	return null;
}

/** The section with `reward` as one to hand out, unless it is in there, which
 * `isSame` decides. Null when it isn't a list. */
export function addReward(
	section: string,
	reward: Pick<TaskRow, "text" | "detail">,
	isSame: (row: TaskRow) => boolean = (row) => isSameText(row, reward)
): { section: string; added: number } | null {
	const { rows, malformed } = parseRewards(section);
	if (malformed) return null;
	if (rows.some(isSame)) return { section, added: 0 };
	return { section: appendTaskRows(section, [{ ...reward, done: false }]), added: 1 };
}

/** What a session's note says wasn't handed out. */
export function rewardsLeft(body: string): TaskRow[] {
	return rewardsIn(sectionContent(body, "Rewards")).filter((row) => !row.done && !row.isPlain);
}
