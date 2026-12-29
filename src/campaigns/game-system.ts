// Pure — no `obsidian` import. What a campaign's System field says about the
// 5e tools (SCHEMA.md, "Campaign"): free text, so this reads it as people type it.

import type { CampaignModel } from "./types";

/** "5e", "5.5e", "5e2024", "DnD5e", "A5E", "5th edition", "5. Edition", "5ª
 * edición", or no more than the number. Not the end of a longer one ("15e", "3.5e"). */
const FIFTH_RE = /^5(?:\.0)?(?:th)?$|(?:^|[^\d.])5(?:\.\d+)? ?(?:th|a|\.)? ?-?(?:e(?:(?:20)?\d\d)?|ed|edition|edicion|edizione|editie)\b/;
/** The rules by number or year alone, and games that use them under another name. */
const FIFTH_BY_NAME_RE = /(?:^|[^\d.])5\.(?:5|24)\b|\bfifth ed|\bsrd ?5|\btales of the valiant\b|\blevel up\b|\bblack flag\b/;
const DND_RE = /\b(?:one)?d ?(?:&|n|and) ?d(?:\b|(?=5))|\bdd ?5|\b(?:dungeons?|donjons?) ?(?:&|n|and|et) ?dragons?\b/;
const OLDER_RE =
	/(?:^|[^\d.])(?:[0-4](?:st|nd|rd|th)? ?-?(?:e|ed|edition)|3\.5e?|3\.x)\b|\b(?:first|second|third|fourth|original|classic|basic(?! rules)|advanced|expert|becmi|bx|b\/x|cyclopedia)\b|(?:\bd ?(?:&|n|and) ?d|\bdragons?) ?\(?v?[0-4](?:\.\d\b|(?:st|nd|rd|th)?\)?$)/;

/** Any wording of 5e, and D&D without an older edition. A miss hides tools that
 * a GM had, a false hit shows some they can ignore: so "Vampire 5th edition"
 * counts too. The campaign's own choice corrects either. */
export function is5e(system: string): boolean {
	const text = system.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim();
	return FIFTH_RE.test(text) || FIFTH_BY_NAME_RE.test(text) || (DND_RE.test(text) && !OLDER_RE.test(text));
}

/** What goes by the System field alone. No system named: shown, as before
 * System meant anything. */
export function systemHas5e(system: string | undefined): boolean {
	return !system?.trim() || is5e(system);
}

/** Whether this campaign shows the 5e tools that the settings leave on. */
export function campaignHas5e(campaign: Pick<CampaignModel, "system" | "dnd5e"> | null): boolean {
	return campaign?.dnd5e ? campaign.dnd5e === "show" : systemHas5e(campaign?.system);
}
