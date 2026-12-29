// Pure — no `obsidian` import. Lenient readers + strict writers for the
// lightweight entity note types created from the prep board (SCHEMA.md: PC,
// NPC, location). Mirrors the shape of campaign-schema.ts/session-schema.ts.

import type { LazyCodec } from "../lib/frontmatter";
import { readLink } from "../lib/lazy-list";

export interface PcFm {
	campaign: string;
	player?: string;
	role?: string;
	/** Optional character level (0-99: games differ), M10: sizes the 5e
	 * encounter benchmark card, which only counts 1-20. Absent when never set —
	 * the benchmark card falls back to a manual override in that case, never a
	 * guessed default. */
	level?: number;
}

export interface NpcFm {
	campaign: string;
	role?: string;
	location?: string;
	/** Absent = "alive". */
	status: "alive" | "dead";
}

export interface LocationFm {
	campaign: string;
}

/** Quest note (M15): the quest generator's "Save as note" output promoted to
 * a managed, linkable entity instead of a loose markdown file. */
export interface QuestFm {
	campaign: string;
	/** Absent = "open". */
	status: "open" | "done";
}

function readOptionalString(value: unknown): string | undefined {
	return typeof value === "string" && value.length > 0 ? value : undefined;
}

export const MAX_LEVEL = 99;

/** Lenient: accepts a finite number in 0-99, tolerates a numeric string
 * (hand-edited frontmatter, or a form), and drops anything else rather than
 * throwing — "cleared = deleted" means an absent/malformed level just falls
 * back to the benchmark card's manual override. */
export function readLevel(value: unknown): number | undefined {
	const isText = typeof value === "string" && value.trim().length > 0; // Number("") is 0
	const num = typeof value === "number" ? value : isText ? Number(value) : NaN;
	if (!Number.isFinite(num)) return undefined;
	const rounded = Math.round(num);
	return rounded >= 0 && rounded <= MAX_LEVEL ? rounded : undefined;
}

export function readPcFm(fm: unknown): PcFm | null {
	if (typeof fm !== "object" || fm === null) return null;
	const source = fm as Record<string, unknown>;
	const campaign = readLink(source.campaign);
	if (!campaign) return null;
	return {
		campaign,
		player: readOptionalString(source.player),
		role: readOptionalString(source.role),
		level: readLevel(source.level),
	};
}

export function writePcFm(model: PcFm): Record<string, unknown> {
	return {
		type: "pc",
		campaign: model.campaign,
		player: model.player ?? "",
		role: model.role ?? "",
		level: model.level ?? "",
	};
}

export function readNpcFm(fm: unknown): NpcFm | null {
	if (typeof fm !== "object" || fm === null) return null;
	const source = fm as Record<string, unknown>;
	const campaign = readLink(source.campaign);
	if (!campaign) return null;
	return {
		campaign,
		role: readOptionalString(source.role),
		location: readLink(source.location) ?? undefined,
		status: source.status === "dead" ? "dead" : "alive",
	};
}

export function writeNpcFm(model: NpcFm): Record<string, unknown> {
	return {
		type: "npc",
		campaign: model.campaign,
		role: model.role ?? "",
		location: model.location ?? "",
		status: model.status === "dead" ? "dead" : "",
	};
}

export function readQuestFm(fm: unknown): QuestFm | null {
	if (typeof fm !== "object" || fm === null) return null;
	const source = fm as Record<string, unknown>;
	const campaign = readLink(source.campaign);
	if (!campaign) return null;
	return { campaign, status: source.status === "done" ? "done" : "open" };
}

export function writeQuestFm(model: QuestFm): Record<string, unknown> {
	return {
		type: "quest",
		campaign: model.campaign,
		status: model.status === "done" ? "done" : "",
	};
}

export function readLocationFm(fm: unknown): LocationFm | null {
	if (typeof fm !== "object" || fm === null) return null;
	const source = fm as Record<string, unknown>;
	const campaign = readLink(source.campaign);
	if (!campaign) return null;
	return { campaign };
}

export function writeLocationFm(model: LocationFm): Record<string, unknown> {
	return { type: "location", campaign: model.campaign };
}

export const PC_CODEC: LazyCodec<PcFm> = { type: "pc", read: readPcFm, write: writePcFm };
export const NPC_CODEC: LazyCodec<NpcFm> = { type: "npc", read: readNpcFm, write: writeNpcFm };
export const LOCATION_CODEC: LazyCodec<LocationFm> = { type: "location", read: readLocationFm, write: writeLocationFm };
export const QUEST_CODEC: LazyCodec<QuestFm> = { type: "quest", read: readQuestFm, write: writeQuestFm };
