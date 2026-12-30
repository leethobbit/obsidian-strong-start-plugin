// Pure — no `obsidian` import. Lossless feature-toggle registry (docs/plan.md,
// Inkswell pattern): every feature is ON by default, and is only ever
// switched off by adding its id to `settings.disabledFeatures` — never a
// second "enabled" flag to keep in sync, and never a code path deleted when a
// feature ships. The `dnd5e` id is registered here in M9, well before its own
// UI lands in M10 — registering an id early is fine, the registry doesn't
// imply the feature has any surface yet.

import { campaignHas5e } from "./campaigns/game-system";
import type { CampaignModel } from "./campaigns/types";
import type { LazyCampaignPluginSettings } from "./settings/settings";

export interface FeatureDescriptor {
	id: string;
	label: string;
	description: string;
	/** Only for campaigns that play 5e. Ask with `featureShown`. */
	is5e?: boolean;
}

export const FEATURES: readonly FeatureDescriptor[] = [
	{
		id: "session-zero",
		label: "Session zero",
		description: "The Home destination's session zero checklist and safety-tools sub-tab.",
	},
	{
		id: "dnd5e",
		label: "5e module",
		description:
			"The encounter benchmark, improvised DCs and damage, the monster builder with its reference tables, difficulty dials, the tables of 5e monsters, spells, magic items and stress effects, and the D&D 2024 pack. Campaigns whose system is another game don't show them; the foundation tab can change that.",
		is5e: true,
	},
	{
		id: "solo5e",
		label: "Solo play",
		description:
			"The Lazy Solo 5e oracle tables (chamber events, monument effects, treasures) in the tables panel, plus the solo procedure in Help. For 5e campaigns, like the 5e module.",
		is5e: true,
	},
	{
		id: "scene-carryover",
		label: "Scene carry-over",
		description:
			"Mark scenes played in prep, and bring unplayed scenes over from the previous session. Needed for \"Carry unplayed scenes\".",
	},
];

/**
 * A feature is on unless its id is explicitly listed in `disabledFeatures` —
 * the "lossless" half of the pattern: turning a feature off only hides its
 * UI, it never deletes or migrates the note data underneath, so re-enabling
 * it later picks up right where it left off. An unrecognized id is treated as
 * enabled rather than throwing, so a stale/foreign id left in `data.json`
 * (e.g. from a downgrade) never breaks unrelated features.
 */
export function featureEnabled(settings: Pick<LazyCampaignPluginSettings, "disabledFeatures">, id: string): boolean {
	return !settings.disabledFeatures.includes(id);
}

/** Whether a feature shows in this campaign: switched on in the settings and, if
 * it is for 5e, the campaign plays that. Without a campaign there is nothing to
 * go by, so what the settings say holds. */
export function featureShown(
	settings: Pick<LazyCampaignPluginSettings, "disabledFeatures">,
	id: string,
	campaign: Pick<CampaignModel, "system" | "dnd5e"> | null
): boolean {
	const is5e = FEATURES.find((feature) => feature.id === id)?.is5e === true;
	return featureEnabled(settings, id) && (!is5e || campaignHas5e(campaign));
}

/** The features that don't show in this campaign. */
export function hiddenFeatures(
	settings: Pick<LazyCampaignPluginSettings, "disabledFeatures">,
	campaign: Pick<CampaignModel, "system" | "dnd5e"> | null
): Set<string> {
	return new Set(FEATURES.map(({ id }) => id).filter((id) => !featureShown(settings, id, campaign)));
}
