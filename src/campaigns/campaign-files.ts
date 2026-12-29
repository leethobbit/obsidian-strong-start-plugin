import { TFile, type App } from "obsidian";
import { currentPath, findNote } from "../lib/find-note";
import { patchLazyFrontmatter } from "../lib/frontmatter";
import { packLink } from "../lib/note-link";
import { CAMPAIGN_CODEC, type CampaignFm } from "./campaign-schema";
import type { CampaignStore } from "./campaign-store";
import type { TableCategory } from "../tables/types";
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
		if (!note) return fm;
		// The store doesn't know a pack made a moment ago: its link can be there from
		// one that was in its place before.
		const link = packLink(app, note);
		return fm.packs.some((entry) => entry === link || leadsThere(entry)) ? fm : { ...fm, packs: [...fm.packs, link] };
	});
}

/** Show or hide the built-in tables of some categories; the others stay as the
 * note has them. */
export function setBuiltInsHidden(app: App, campaign: CampaignModel, choices: ReadonlyMap<TableCategory, boolean>): Promise<CampaignFm> {
	const hide = [...choices].filter(([, hidden]) => hidden).map(([category]) => category);
	return patchLazyFrontmatter(app, campaign.path, CAMPAIGN_CODEC, (fm) => {
		const kept = fm.hiddenBuiltIns.filter((category) => choices.get(category) !== false);
		return { ...fm, hiddenBuiltIns: [...kept, ...hide.filter((category) => !kept.includes(category))] };
	});
}

/** Take out an entry that leads to no pack (any more). */
export function dropPackLink(app: App, campaign: CampaignModel, link: string): Promise<CampaignFm> {
	return patchLazyFrontmatter(app, campaign.path, CAMPAIGN_CODEC, (fm) => ({ ...fm, packs: fm.packs.filter((entry) => entry !== link) }));
}
