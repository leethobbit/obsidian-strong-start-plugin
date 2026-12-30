// Obsidian glue for the Generators subtab's "Send to prep"/"Save as note"
// actions (src/views/tables/generators-panel.ts) — reuses the same write
// paths the prep board's step editors go through (self-write marking,
// managed-section helpers, `patchSession`) so a generator insert
// looks identical to a GM typing it in by hand. Kept separate from the pure
// `generators/*.ts` modules per AGENTS.md's purity split.

import type { App, TFile } from "obsidian";
import { newId } from "../lib/id";
import { NoticeError } from "../lib/notify";
import { freeNotePath, parentPath } from "../lib/new-note";
import { updateNoteSection } from "../lib/note-sections";
import { replaceSection } from "../lib/sections";
import { noteNameFor } from "../lib/slug";
import { createLocationNote, createNpcNote, createQuestNote } from "../roster/entity-files";
import { appendTaskRows, parseTaskBulletSection } from "../sessions/bullet-list";
import { addLink } from "../sessions/link-list";
import { parseRewards } from "../sessions/rewards";
import { addSecret } from "../sessions/secrets-ops";
import { patchSession } from "../sessions/session-files";
import type { StepDef } from "../sessions/steps";
import { bulletsForLines, nameOf, oneLiner, renderMarkdown, type GeneratedLine, type GeneratedResult } from "./types";
import type { Makes } from "./generator-schema";
import type { CampaignModel } from "../campaigns/types";
import type { SessionModel } from "../sessions/types";

const STEP_FOR: Record<Makes, string> = { npc: "npcs", location: "locations", quest: "scenes", treasure: "rewards" };

/** The prep steps that a result can go to: the one for what it is, or any that
 * the GM adds something to. */
export function stepsFor(makes: Makes | undefined, steps: readonly StepDef[]): StepDef[] {
	return steps.filter(({ id, storage }) => (makes ? id === STEP_FOR[makes] : storage !== "roster"));
}

/** Add a result to one step of a session, behind what is there. Throws a
 * `NoticeError` if the note doesn't allow it. */
export async function sendToStep(app: App, session: SessionModel, step: StepDef, result: GeneratedResult): Promise<void> {
	const text = oneLiner(result);
	const { fmKey, sectionHeading } = step;
	if (step.storage === "secrets") {
		const id = newId("s");
		await patchSession(app, session.path, (fm) => ({ ...fm, secrets: addSecret(fm.secrets, id, text) }));
	} else if (fmKey !== undefined) {
		const value = fmKey === "npcs" ? (nameOf(result.lines) ?? text) : text;
		await patchSession(app, session.path, (fm) => ({ ...fm, [fmKey]: addLink(fm[fmKey], value) }));
	} else if (sectionHeading !== undefined) {
		const add = step.storage === "section" ? addParagraph : addRow;
		await updateNoteSection(app, session.path, sectionHeading, (current) => add(current, text, sectionHeading));
	}
}

function addParagraph(current: string, text: string): string {
	const before = current.trimEnd();
	return before.length > 0 ? `${before}\n\n${text}` : text;
}

/** Not into a list that the row parser can't safely read back. */
function addRow(current: string, text: string, heading: string): string {
	if ((heading === "Rewards" ? parseRewards : parseTaskBulletSection)(current).malformed) {
		throw new NoticeError(`${heading} was edited by hand — open the note to add it there.`);
	}
	return appendTaskRows(current, [{ text, done: false }]);
}

/** Whether a note's name says all that a line does: "Name: Old Mill" in the note
 * "Old Mill", "Monument: Obelisk" in "Monument Obelisk". */
function saysOnly(noteName: string, { label, text, isName }: GeneratedLine): boolean {
	return isName === true && noteName === (label.toLowerCase() === "name" ? text : `${label} ${text}`).trim();
}

/** Make a note of a result: a managed one that shows in World and can be linked
 * from the steps, for what has a type of its own (SCHEMA.md), else a plain one in
 * the campaign's folder. */
export async function saveAsNote(
	app: App,
	campaign: CampaignModel,
	makes: Makes | undefined,
	result: GeneratedResult
): Promise<TFile> {
	const title = noteNameFor(result.title);
	const text = `${renderMarkdown(result)}\n`;
	if (makes === "npc") {
		const name = nameOf(result.lines);
		return createNpcNote(app, campaign, name ? noteNameFor(name) : title, replaceSection("", "Generator notes", renderMarkdown(result)));
	}
	if (makes === "location") {
		const aspects = bulletsForLines(result.lines.filter((line) => !saysOnly(title, line)));
		return createLocationNote(app, campaign, title, replaceSection("", "Aspects", aspects.join("\n")));
	}
	if (makes === "quest") return createQuestNote(app, campaign, title, text);
	return app.vault.create(freeNotePath(app, parentPath(campaign.path), title), text);
}
