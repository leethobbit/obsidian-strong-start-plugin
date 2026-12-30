import { TFile, type App } from "obsidian";
import { currentPath } from "../lib/find-note";
import { patchLazyFrontmatter } from "../lib/frontmatter";
import { packEntry } from "../lib/note-link";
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
	if (use && packEntry(app, pack) === null) throw new Error(`Pack note not found: ${pack}`);
	const leadsThere = (link: string): boolean => store.linkedPack(link, currentPath(app, campaign.path)) === currentPath(app, pack);
	return patchLazyFrontmatter(app, campaign.path, CAMPAIGN_CODEC, (fm) => {
		if (!use) return { ...fm, packs: fm.packs.filter((link) => !leadsThere(link)) };
		// The store doesn't know a pack made a moment ago: its link can be there from
		// one that was in its place before.
		const added = packEntry(app, pack);
		return added === null || fm.packs.some((entry) => entry === added || leadsThere(entry)) ? fm : { ...fm, packs: [...fm.packs, added] };
	});
}

/** Have a campaign use `copy` (path) in the place of the built-in pack that it is
 * a copy of. One that was on by itself has no place in the list: its copy comes
 * last, as it did. */
export async function usePackCopy(app: App, store: CampaignStore, campaign: CampaignModel, builtIn: string, copy: string): Promise<CampaignFm> {
	if (packEntry(app, copy) === null) throw new Error(`Pack note not found: ${copy}`);
	const isOriginal = (entry: string): boolean => store.builtIn.named(entry) === builtIn;
	return patchLazyFrontmatter(app, campaign.path, CAMPAIGN_CODEC, (fm) => {
		const added = packEntry(app, copy);
		if (added === null) return fm;
		const others = fm.packs.filter((entry) => entry !== added);
		const at = others.findIndex(isOriginal);
		if (at === -1) return { ...fm, packs: fm.packs.includes(added) ? fm.packs : [...fm.packs, added] };
		return { ...fm, packs: others.flatMap((entry, i) => (i === at ? [added] : isOriginal(entry) ? [] : [entry])) };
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

/** Take out an entry that names no pack (any more). */
export function dropPackLink(app: App, campaign: CampaignModel, link: string): Promise<CampaignFm> {
	return patchLazyFrontmatter(app, campaign.path, CAMPAIGN_CODEC, (fm) => ({ ...fm, packs: fm.packs.filter((entry) => entry !== link) }));
}
