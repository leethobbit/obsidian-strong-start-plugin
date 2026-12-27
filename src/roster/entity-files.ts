import { normalizePath, Notice, TFile, type App } from "obsidian";
import { renameNote } from "../campaigns/campaign-link";
import { currentPath } from "../lib/find-note";
import { createLazyNote } from "../lib/frontmatter";
import { ensureFolder, freeNotePath, parentPath } from "../lib/new-note";
import { campaignLink } from "../lib/note-link";
import { toSafeFilename } from "../lib/slug";
import {
	writeLocationFm,
	writeNpcFm,
	writePcFm,
	writeQuestFm,
	type NpcFm,
	type PcFm,
	type QuestFm,
} from "./entity-schema";
import type { CampaignModel } from "../campaigns/types";

/**
 * Create-note flows for the three lightweight entity types the prep board can
 * spawn (PC/NPC/location) — fixed subfolder names under the campaign folder
 * (AGENTS.md), no `id` field (SCHEMA.md has none for these types).
 */

/** Exported for the 5e monster builder (src/dnd5e/monster-files.ts) — same
 * fixed-subfolder + collision-disambiguation policy for `type: monster`.
 * `fm` gets the link to the campaign. */
export async function createEntityNote(
	app: App,
	campaign: CampaignModel,
	subfolder: string,
	name: string,
	fm: (campaign: string) => Record<string, unknown>,
	body = ""
): Promise<TFile> {
	const folder = await ensureFolder(app, normalizePath(`${parentPath(currentPath(app, campaign.path))}/${subfolder}`));
	const safeName = toSafeFilename(name);
	// Name collision — disambiguate rather than silently overwrite an
	// existing note (same policy as create-campaign.ts).
	const path = freeNotePath(app, folder, safeName, `${safeName} ${Date.now().toString(36)}`);
	return createLazyNote(app, path, fm(campaignLink(app, campaign, safeName)), body);
}

/** `body` lets the campaign creation wizard's party step (docs/plan.md M8)
 * seed a one-liner into the freeform PC body in one write. */
export async function createPcNote(
	app: App,
	campaign: CampaignModel,
	name: string,
	player: string,
	body = "",
	fields: Pick<PcFm, "role" | "level"> = {}
): Promise<TFile> {
	return createEntityNote(app, campaign, "PCs", name, (link) => writePcFm({ campaign: link, player, ...fields }), body);
}

/** `body` lets generator "Save as note" flows (`src/generators/insert.ts`)
 * seed the freeform NPC body in one write instead of create-then-append. */
export async function createNpcNote(
	app: App,
	campaign: CampaignModel,
	name: string,
	body = "",
	fields: Partial<Omit<NpcFm, "campaign">> = {}
): Promise<TFile> {
	return createEntityNote(app, campaign, "NPCs", name, (link) => writeNpcFm({ campaign: link, status: "alive", ...fields }), body);
}

/** `body` lets generator "Save as note" flows seed `## Aspects` in one write
 * (SCHEMA.md: location body carries the three fantastic aspects as bullets). */
export async function createLocationNote(app: App, campaign: CampaignModel, name: string, body = ""): Promise<TFile> {
	return createEntityNote(app, campaign, "Locations", name, (link) => writeLocationFm({ campaign: link }), body);
}

/**
 * Rename an entity note in place (M17, the entity editor's rename-on-save):
 * same collision-abort + `renameNote` (wikilink-updating) logic as
 * `renameSessionNote` (src/sessions/session-files.ts), but returns the renamed
 * `TFile` so the caller's subsequent frontmatter/body writes target the new
 * path — a partial save under the old name is never acceptable. Returns null
 * on any abort (missing file, empty name, collision), after surfacing a
 * Notice.
 */
export async function renameEntityNote(app: App, path: string, newName: string): Promise<TFile | null> {
	const file = app.vault.getFileByPath(path);
	if (!(file instanceof TFile)) return null;

	const safeName = toSafeFilename(newName);
	if (safeName.length === 0) {
		new Notice("Give the note a name first.");
		return null;
	}
	if (safeName === file.basename) return file;

	const newPath = normalizePath(`${parentPath(path)}/${safeName}.md`);
	if (app.vault.getFileByPath(newPath)) {
		new Notice(`A note named "${safeName}" already exists there.`);
		return null;
	}
	await renameNote(app, file, newPath);
	return file;
}

/** Quest notes (M15): the quest generator's "Save as note" target — a managed
 * `type: quest` entity under `<campaign>/Quests/`, linkable from scenes and
 * session chips like any other note. Body is freeform (the generated quest
 * outline seeds it). */
export async function createQuestNote(
	app: App,
	campaign: CampaignModel,
	name: string,
	body = "",
	fields: Partial<Omit<QuestFm, "campaign">> = {}
): Promise<TFile> {
	return createEntityNote(app, campaign, "Quests", name, (link) => writeQuestFm({ campaign: link, status: "open", ...fields }), body);
}
