// Pure — no `obsidian` import. The rows under `## Rewards`: `- [ ]` is still to
// be handed out, `- [x]` has been. A plain bullet, from an older version or
// written by hand, doesn't say. It is never brought forward: every reward of an
// old session would come back.

import { sectionContent } from "../lib/sections";
import { appendTaskRows, parseBulletSection, renderBulletRows, type ListFormat, type TaskParseResult, type TaskRef, type TaskRow } from "./bullet-list";
import { isSameText } from "./scene-carryover";

const BOX_RE = /^\[([ xX])\](?:\s+(.*))?$/;

export function parseRewards(section: string): TaskParseResult {
	const { rows, malformed } = parseBulletSection(section);
	return { rows: rows.map(readBox).filter((row) => row.text.length > 0), malformed };
}

function readBox(row: string): TaskRow {
	const box = BOX_RE.exec(row);
	return box ? { text: box[2] ?? "", done: box[1] !== " " } : { text: row, done: false, isPlain: true };
}

export function renderRewards(rows: readonly TaskRow[]): string {
	return renderBulletRows(
		rows.map(({ text, done, isPlain }) => {
			if (text.trim().length === 0 || (isPlain && !done)) return text;
			return `[${done ? "x" : " "}] ${text.trim()}`;
		})
	);
}

export const REWARD_LIST: ListFormat = { parse: parseRewards, render: renderRewards };

/** Say of one reward in the section as it is now whether it has been handed
 * out. Changes that line's box and nothing else. Null when it isn't there any
 * more. */
export function setRewardDone(section: string, ref: TaskRef, done: boolean): string | null {
	const lines = section.split("\n");
	let seen = 0;
	for (let i = 0; i < lines.length; i++) {
		if (parseRewards(lines[i]).rows[0]?.text !== ref.text) continue;
		if (seen++ < ref.nth) continue;
		lines[i] = lines[i].replace(/^(\s*[-*]\s+)(?:\[[ xX]\]\s+)?/, `$1[${done ? "x" : " "}] `);
		return lines.join("\n");
	}
	return null;
}

/** The section with `text` as a reward to hand out, unless it is in there.
 * Null when it isn't a list. */
export function addReward(section: string, text: string): { section: string; added: number } | null {
	const { rows, malformed } = parseRewards(section);
	if (malformed) return null;
	if (rows.some((row) => isSameText(row, { text }))) return { section, added: 0 };
	return { section: appendTaskRows(section, [{ text, done: false }]), added: 1 };
}

/** What a session's note says wasn't handed out. */
export function rewardsLeft(body: string): TaskRow[] {
	return parseRewards(sectionContent(body, "Rewards")).rows.filter((row) => !row.done && !row.isPlain);
}
