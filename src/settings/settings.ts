// Pure settings model — no `obsidian` import, so tests can import it.
export interface LazyCampaignPluginSettings {
	/** Root folder for campaign folders/notes, relative to the vault root. */
	campaignRoot: string;
	/** Feature ids currently switched off (`src/features.ts`) — a feature is
	 * on unless its id appears here. */
	disabledFeatures: string[];
	/** Seed each new session's Scenes with the latest session's unplayed
	 * (unchecked) scenes (`sessions/scene-carryover.ts`). */
	carryScenes: boolean;
}

/** Where "New table" puts the GM's own tables. */
export function ownTablesFolder(settings: Pick<LazyCampaignPluginSettings, "campaignRoot">): string {
	return inRoot(settings, "Tables");
}

/** And "New generator" their generators. */
export function ownGeneratorsFolder(settings: Pick<LazyCampaignPluginSettings, "campaignRoot">): string {
	return inRoot(settings, "Generators");
}

/** And where the copy of a built-in pack goes, in a folder of its own. */
export function ownPacksFolder(settings: Pick<LazyCampaignPluginSettings, "campaignRoot">): string {
	return inRoot(settings, "Packs");
}

function inRoot({ campaignRoot }: Pick<LazyCampaignPluginSettings, "campaignRoot">, folder: string): string {
	return [...campaignRoot.split("/"), folder].filter((part) => part.length > 0).join("/");
}

export const DEFAULT_SETTINGS: LazyCampaignPluginSettings = {
	campaignRoot: "Campaigns",
	disabledFeatures: [],
	carryScenes: false,
};
