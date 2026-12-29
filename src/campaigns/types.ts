// Pure — no `obsidian` import.

import type { TableCategory } from "../tables/types";

export type CampaignStatus = "active" | "archived";
export type Dnd5eChoice = "show" | "hide";

export interface CampaignModel {
	id: string;
	name: string;
	/** Vault path of the campaign note (folder-note style). */
	path: string;
	system?: string;
	/** The GM's own choice about the 5e tools. Absent: the system decides
	 * (`campaignHas5e` in `game-system.ts`). */
	dnd5e?: Dnd5eChoice;
	/** The packs it uses, as links (`CampaignStore.packsOf`). Absent: none. */
	packs?: readonly string[];
	/** The categories whose built-in tables it doesn't list. Absent: none. */
	hiddenBuiltIns?: readonly TableCategory[];
	status: CampaignStatus;
}

// Re-exported so campaign-facing modules (store, panels) can pull both models
// from one place without also reaching into `src/sessions/`.
export type { SessionModel } from "../sessions/types";
