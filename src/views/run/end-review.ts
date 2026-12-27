// What End session asks after the recap, and how the answers are saved. Each
// goes into the note it belongs to (quest, NPC, campaign, session), as an edit
// of its own.

import type { App } from "obsidian";
import { readCampaignBody } from "../../campaigns/campaign-files";
import { nextPortents, setPortentDone } from "../../campaigns/fronts";
import { patchLazyFrontmatter } from "../../lib/frontmatter";
import { resolveLink } from "../../lib/note-link";
import { updateNoteSection } from "../../lib/note-sections";
import { sectionContent } from "../../lib/sections";
import { noteNameFor } from "../../lib/slug";
import { createQuestNote } from "../../roster/entity-files";
import { NPC_CODEC, QUEST_CODEC, type NpcFm, type QuestFm } from "../../roster/entity-schema";
import type { NpcNoteModel, QuestNoteModel } from "../../roster/types";
import type { CampaignModel } from "../../campaigns/types";
import { taskRef } from "../../sessions/bullet-list";
import { isWikilink, shownText } from "../../sessions/link-list";
import { parseRewards, setRewardDone } from "../../sessions/rewards";
import { addSecret, editSecretText } from "../../sessions/secrets-ops";
import { patchSession } from "../../sessions/session-files";
import type { SessionModel } from "../../sessions/types";

/** One line to tick. */
export interface ReviewTick {
	label: string;
	/** Where it comes from, if the group's heading doesn't say. */
	from?: string;
	isTicked: boolean;
	/** What the note says. Null: it doesn't, so leaving the box empty is an
	 * answer too. */
	saved: boolean | null;
	save: (isTicked: boolean) => Promise<unknown>;
}

export interface ReviewGroup {
	heading: string;
	ticks: ReviewTick[];
}

/** Something left hanging, in the GM's words. */
export interface LooseEnd {
	/** The secret's, so that a second try doesn't add it twice. */
	id: string;
	text: string;
	kind: "secret" | "quest";
	isSaved: boolean;
}

export function questGroup(app: App, quests: readonly QuestNoteModel[]): ReviewGroup {
	return {
		heading: "Quests finished",
		ticks: quests
			.filter((quest) => quest.status === "open")
			.map(({ name, path }) => ({
				label: name,
				isTicked: false,
				saved: false,
				save: (isDone) => patchLazyFrontmatter<QuestFm>(app, path, QUEST_CODEC, (fm) => ({ ...fm, status: isDone ? "done" : "open" })),
			})),
	};
}

/** Those the session lists. `npcs` are the campaign's. */
export function npcGroup(app: App, session: SessionModel, npcs: readonly NpcNoteModel[]): ReviewGroup {
	const listed = new Set(session.npcs.map((entry) => pathOf(app, entry, session.path, npcs)));
	return {
		heading: "NPCs who died",
		ticks: npcs
			.filter((npc) => npc.status === "alive" && listed.has(npc.path))
			.map(({ name, path }) => ({
				label: name,
				isTicked: false,
				saved: false,
				save: (isDead) => patchLazyFrontmatter<NpcFm>(app, path, NPC_CODEC, (fm) => ({ ...fm, status: isDead ? "dead" : "alive" })),
			})),
	};
}

function pathOf(app: App, entry: string, sessionPath: string, npcs: readonly NpcNoteModel[]): string | undefined {
	if (isWikilink(entry)) return resolveLink(app, entry, sessionPath, npcs)?.path;
	const name = entry.trim().toLowerCase();
	const named = npcs.filter((npc) => npc.name.toLowerCase() === name);
	return named.length === 1 ? named[0].path : undefined;
}

export function rewardGroup(app: App, session: SessionModel, body: string): ReviewGroup {
	const { rows } = parseRewards(sectionContent(body, "Rewards"));
	return {
		heading: "Rewards handed out",
		ticks: rows.flatMap((row, i) => {
			if (row.done) return [];
			const ref = taskRef(rows, i);
			const save = (isOut: boolean): Promise<void> => editSection(app, session.path, "Rewards", isOut, (section) => setRewardDone(section, ref, isOut));
			return [{ label: shownText(row.text), isTicked: false, saved: row.isPlain ? null : false, save }];
		}),
	};
}

/** Null when the campaign's note can't be read. */
export async function portentGroup(app: App, campaign: CampaignModel): Promise<ReviewGroup | null> {
	let body: string;
	try {
		body = await readCampaignBody(app, campaign.path);
	} catch (error) {
		console.error(`Strong Start: couldn't read ${campaign.path}`, error);
		return null;
	}
	return {
		heading: "Portents that came true",
		ticks: nextPortents(sectionContent(body, "Fronts")).map((portent) => ({
			label: shownText(portent.text),
			from: portent.front.name,
			isTicked: false,
			saved: false,
			save: (isDone) => editSection(app, campaign.path, "Fronts", isDone, (section) => setPortentDone(section, portent, isDone)),
		})),
	};
}

/** `change` returns null when what it is about isn't there any more. Then a
 * tick can't be saved, and an empty box doesn't have to be. */
async function editSection(app: App, path: string, heading: string, isTicked: boolean, change: (section: string) => string | null): Promise<void> {
	let isThere = true;
	await updateNoteSection(app, path, heading, (section) => {
		const next = change(section);
		isThere = next !== null;
		return next;
	});
	if (!isThere && isTicked) throw new Error(`Not under "${heading}" any more: ${path}`);
}

/** Save what isn't yet. One that fails doesn't keep the others from being
 * saved. Returns the lines that failed. */
export async function saveReview(
	app: App,
	campaign: CampaignModel,
	session: SessionModel,
	ticks: readonly ReviewTick[],
	looseEnds: readonly LooseEnd[]
): Promise<string[]> {
	const failed: string[] = [];
	const attempt = async (label: string, save: () => Promise<unknown>): Promise<boolean> => {
		try {
			await save();
			return true;
		} catch (error) {
			console.error(`Strong Start: couldn't save "${label}"`, error);
			failed.push(label);
			return false;
		}
	};
	for (const tick of ticks) {
		const { isTicked } = tick;
		if (isTicked !== tick.saved && (await attempt(tick.label, () => tick.save(isTicked)))) tick.saved = isTicked;
	}
	for (const end of looseEnds) {
		const text = end.text.trim();
		if (end.isSaved || text.length === 0) continue;
		end.isSaved = await attempt(text, () => saveLooseEnd(app, campaign, session, { ...end, text }));
	}
	return failed;
}

async function saveLooseEnd(app: App, campaign: CampaignModel, session: SessionModel, { id, text, kind }: LooseEnd): Promise<void> {
	if (kind === "secret") {
		await patchSession(app, session.path, (fm) => ({ ...fm, secrets: editSecretText(addSecret(fm.secrets, id, text), id, text) }));
		return;
	}
	const name = noteNameFor(shownText(text));
	// A file's name can't hold everything.
	await createQuestNote(app, campaign, name, name === text ? "" : `${text}\n`);
}
