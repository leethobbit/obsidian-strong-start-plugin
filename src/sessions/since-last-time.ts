// Pure — no `obsidian` import. "Since last time" in prep step 1: what earlier
// sessions left unresolved. Read from where it lives (the previous session's
// note, the quest notes, the campaign's fronts) on every draw, never stored in
// the session: a line only gets in there when the GM makes it a scene or a
// secret.

import { nextPortent, parseFronts } from "../campaigns/fronts";
import { sectionContent } from "../lib/sections";
import type { TaskRow } from "./bullet-list";
import { isSameText, unplayedScenes } from "./scene-carryover";

/** One line that can become a scene or a secret. */
export interface Thread {
	/** Tells it from the others, also after a redraw. */
	key: string;
	/** What the scene or the secret will say. */
	text: string;
	/** A scene's own detail block. */
	detail?: string;
	/** Another scene has the same text: only the detail tells them apart. */
	hasTwin?: boolean;
	/** Where it comes from, if the group's label doesn't say. */
	from?: string;
	/** Its note, if it has one of its own. */
	path?: string;
}

export interface ThreadGroup {
	id: "scenes" | "wishes" | "quests" | "fronts";
	label: string;
	threads: Thread[];
	/** False for scenes: they are scenes already. */
	canBeSecret: boolean;
}

export interface ThreadSources {
	/** The previous session's note, "" if there is none. */
	priorBody: string;
	campaignBody: string;
	openQuests: ReadonlyArray<{ name: string; path: string }>;
	/** Off when unplayed scenes are carried over anyway, or not wanted at all. */
	withScenes: boolean;
}

/** Everything unresolved, in the order it is shown. Empty groups are left out. */
export function openThreads(sources: ThreadSources): ThreadGroup[] {
	const scenes = sources.withScenes ? unplayedScenes(sources.priorBody) : [];
	const groups: ThreadGroup[] = [
		{
			id: "scenes",
			label: "Not played yet",
			threads: scenes.map((row) => {
				const hasTwin = scenes.some((other) => isSameText(other, row) && !isSameDetail(other, row));
				return { ...asThread(row), key: hasTwin ? `scene-${row.text}-${row.detail ?? ""}` : `scene-${row.text}`, hasTwin };
			}),
			canBeSecret: false,
		},
		{
			id: "wishes",
			label: "Wishes",
			threads: wishesOf(sources.priorBody).map((text) => ({ key: `wish-${text}`, text })),
			canBeSecret: true,
		},
		{
			id: "quests",
			label: "Open quests",
			threads: sources.openQuests.map(({ name, path }) => ({ key: `quest-${path}`, text: name, path })),
			canBeSecret: true,
		},
		{
			id: "fronts",
			label: "Next on each front",
			threads: parseFronts(sectionContent(sources.campaignBody, "Fronts")).flatMap((front) => {
				const next = nextPortent(front);
				if (!next) return [];
				return [{ key: `front-${front.name}-${next.text}`, text: next.text, from: next.isDoom ? `${front.name}: doom` : front.name }];
			}),
			canBeSecret: true,
		},
	];
	return groups.map((group) => ({ ...group, threads: eachOnce(group.threads) })).filter((group) => group.threads.length > 0);
}

function asThread({ text, detail }: TaskRow): Pick<Thread, "text" | "detail"> {
	return detail === undefined ? { text } : { text, detail };
}

function eachOnce(threads: readonly Thread[]): Thread[] {
	return threads.filter((thread, i) => threads.findIndex((other) => other.key === thread.key) === i);
}

export function recapOf(priorBody: string): string {
	return sectionContent(priorBody, "Recap").trim();
}

const FEEDBACK_RE = /^\*\*(Stars|Wishes):\*\*\s*(.*)$/i;

/** The wishes End session saved, one per line. The section holds the stars as
 * well, and has both twice if the session was ended twice. */
export function wishesOf(priorBody: string): string[] {
	const wishes: string[] = [];
	let isWish = false;
	for (const line of sectionContent(priorBody, "Stars and wishes").split("\n")) {
		const marked = FEEDBACK_RE.exec(line.trim());
		if (marked) isWish = marked[1].toLowerCase() === "wishes";
		const text = (marked ? marked[2] : line).replace(/^\s*[-*]\s+(?:\[[ xX]\]\s+)?/, "").trim();
		if (isWish && text.length > 0) wishes.push(text);
	}
	return wishes;
}

/** True if `row`, a scene or a secret of the open session, is this line. The
 * detail can be reworded there, so it only counts where it has to. */
export function isMadeFrom(thread: Pick<Thread, "text" | "detail" | "hasTwin">, row: { text: string; detail?: string }): boolean {
	return isSameText(thread, row) && (!thread.hasTwin || isSameDetail(thread, row));
}

function isSameDetail(a: { detail?: string }, b: { detail?: string }): boolean {
	return (a.detail ?? "").trim() === (b.detail ?? "").trim();
}
