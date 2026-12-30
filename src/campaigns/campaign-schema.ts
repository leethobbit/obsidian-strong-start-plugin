// Pure — no `obsidian` import.
import { buildScaffold, replaceSection } from "../lib/sections";
import { renderBulletRows } from "../sessions/bullet-list";
import { frontFromWizardInput, renderFronts, type WizardFrontInput } from "./fronts";
import type { CampaignModel, CampaignStatus, Dnd5eChoice } from "./types";
import type { LazyCodec } from "../lib/frontmatter";
import { asText, readTextList } from "../lib/lazy-list";
import { builtInEntry, builtInId } from "../tables/packs";
import { readCategory } from "../tables/table-schema";
import type { TableCategory } from "../tables/types";

export interface CampaignFm {
	id: string;
	system?: string;
	dnd5e?: Dnd5eChoice;
	/** Links to pack notes, and `built-in:<id>` for those in the plugin's code. The
	 * first one counts first. */
	packs: string[];
	hiddenBuiltIns: TableCategory[];
	status: CampaignStatus;
}

const VALID_STATUS = new Set<CampaignStatus>(["active", "archived"]);

/** Lenient reader: tolerates missing/extra fields and junk status values.
 * Returns null when the object lacks the minimum viable shape (no stable id). */
export function readCampaignFm(fm: unknown): CampaignFm | null {
	if (typeof fm !== "object" || fm === null) return null;
	const source = fm as Record<string, unknown>;
	if (typeof source.id !== "string" || source.id.length === 0) return null;

	const status =
		typeof source.status === "string" && VALID_STATUS.has(source.status as CampaignStatus)
			? (source.status as CampaignStatus)
			: "active";

	return {
		id: source.id,
		status,
		system: readSystem(source.system),
		dnd5e: readChoice(source.dnd5e),
		packs: readTextList(source.packs).map(readPack),
		hiddenBuiltIns: readTextList(source.hiddenBuiltIns).flatMap((text) => readCategory(text) ?? []),
	};
}

/** Without quotes, YAML makes numbers of `3.5` and of `5e14`. The first is still
 * what was written, the second is 500000000000000: that says nothing. */
function readSystem(value: unknown): string | undefined {
	if (typeof value === "number" && !(value < 1000)) return undefined;
	return asText(value) ?? undefined;
}

/** `[[Packs/Dark/Dark|Dark]]` without quotes is a list to YAML, brackets gone. */
function readPack(text: string): string {
	const id = builtInId(text);
	if (id !== undefined) return builtInEntry(id);
	return text.includes("[[") ? text : `[[${text}]]`;
}

/** Also as someone would write it by hand. */
function readChoice(value: unknown): Dnd5eChoice | undefined {
	const text = typeof value === "string" ? value.trim().toLowerCase() : value;
	if (text === true || text === "show" || text === "on" || text === "yes") return "show";
	if (text === false || text === "hide" || text === "off" || text === "no") return "hide";
	return undefined;
}

/** Strict writer: canonical shape. Absent-state markers (`""`, and `status`
 * left as `""` for the default "active") are pruned by `lib/frontmatter.ts`
 * on write, not here. */
export function writeCampaignFm(model: Pick<CampaignModel, "id" | "system" | "dnd5e" | "packs" | "hiddenBuiltIns" | "status">): Record<string, unknown> {
	return {
		type: "campaign",
		id: model.id,
		system: model.system ?? "",
		dnd5e: model.dnd5e ?? "",
		packs: model.packs ?? [],
		hiddenBuiltIns: model.hiddenBuiltIns ?? [],
		status: model.status === "archived" ? "archived" : "",
	};
}

export const CAMPAIGN_BODY_SECTIONS = ["Campaign pitch", "Six truths", "Fronts", "House rules"] as const;

/** Fresh campaign note body: one empty managed section per heading, in order. */
export function campaignBodyScaffold(): string {
	return buildScaffold(CAMPAIGN_BODY_SECTIONS);
}

/**
 * Build a campaign note body from the guided creation wizard's collected
 * state (`views/home/campaign-wizard.ts`) — starts from the same empty
 * scaffold every quick-create note gets, then fills in whichever sections the
 * GM actually populated (an all-skipped wizard run produces the identical
 * scaffold `campaignBodyScaffold()` would). Party rows aren't a body
 * section — the wizard writes those as separate PC notes.
 */
export function buildCampaignBody(pitch: string, truths: readonly string[], fronts: readonly WizardFrontInput[]): string {
	let body = campaignBodyScaffold();
	body = replaceSection(body, "Campaign pitch", pitch.trim());
	body = replaceSection(body, "Six truths", renderBulletRows(truths));
	body = replaceSection(body, "Fronts", renderFronts(fronts.map(frontFromWizardInput)));
	return body;
}

export const CAMPAIGN_CODEC: LazyCodec<CampaignFm> = { type: "campaign", read: readCampaignFm, write: writeCampaignFm };
