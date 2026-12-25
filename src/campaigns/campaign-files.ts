import { TFile, type App } from "obsidian";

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
