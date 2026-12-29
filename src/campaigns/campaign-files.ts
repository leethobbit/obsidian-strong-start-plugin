import { TFile, type App } from "obsidian";
import { currentPath, findNote } from "../lib/find-note";
import { patchLazyFrontmatter } from "../lib/frontmatter";
import { packLink } from "../lib/note-link";
import { CAMPAIGN_CODEC, type CampaignFm } from "./campaign-schema";
import type { CampaignStore } from "./campaign-store";
import type { CampaignModel } from "./types";

/**
 * Read a campaign note's current body text for display/parsing — `cachedRead`
 * per AGENTS.md ("Vault API: `cachedRead()` for display"). Empty string if
 * the note can't be found (moved/deleted out from under an open panel).
 */
export async function readCampaignBody(app: App, path: string): Promise<string> {
	const file = app.vault.getFileByPath(path);
	if (!(file instanceof TFile)) return "";
	return app.vault.cachedRead(file);
}

/** Have a campaign use the pack at `pack`, or no longer. The last one ticked
 * comes last: where two packs have a table of the same id, the first counts. */
export async function setPackUsed(
	app: App,
	store: CampaignStore,
	campaign: CampaignModel,
	pack: string,
	use: boolean
): Promise<CampaignFm> {
	const note = findNote(app, pack);
	if (use && !note) throw new Error(`Pack note not found: ${pack}`);
	const leadsThere = (link: string): boolean => store.linkedPack(link, currentPath(app, campaign.path)) === currentPath(app, pack);
	return patchLazyFrontmatter(app, campaign.path, CAMPAIGN_CODEC, (fm) => {
		if (!use) return { ...fm, packs: fm.packs.filter((link) => !leadsThere(link)) };
		return note && !fm.packs.some(leadsThere) ? { ...fm, packs: [...fm.packs, packLink(app, note)] } : fm;
	});
}

/** Take out an entry that leads to no pack (any more). */
export function dropPackLink(app: App, campaign: CampaignModel, link: string): Promise<CampaignFm> {
	return patchLazyFrontmatter(app, campaign.path, CAMPAIGN_CODEC, (fm) => ({ ...fm, packs: fm.packs.filter((entry) => entry !== link) }));
}
