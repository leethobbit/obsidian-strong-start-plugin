// Pure — no `obsidian` import. Optional scene carry-over between sessions:
// the `scene-carryover` feature (prep's played toggle + "Bring over
// unplayed"), and on top of it the `carryScenes` setting, which seeds each new
// session's Scenes with the latest session's unplayed rows.
//
// Unlike secrets (carryover.ts), scenes have no ids and no history — they're
// body bullets — so this only ever looks at the single latest prior session.
// That keeps it simple and means a carried scene the GM deletes stays deleted:
// there's no older copy for a later carry to resurrect.

import { appendTaskRows, parseTaskBulletSection, renderTaskBulletRows, type TaskRow } from "./bullet-list";
import { sectionContent } from "../lib/sections";
import { featureEnabled } from "../features";
import type { LazyCampaignPluginSettings } from "../settings/settings";
import type { SessionModel } from "./types";

type CarrySettings = Pick<LazyCampaignPluginSettings, "disabledFeatures" | "carryScenes">;

/** The feature switch: prep's played toggle and "Bring over unplayed". */
export function sceneCarryEnabled(settings: CarrySettings): boolean {
	return featureEnabled(settings, "scene-carryover");
}

/** Automatic carry at session creation — needs the feature on as well. */
export function autoCarryScenes(settings: CarrySettings): boolean {
	return sceneCarryEnabled(settings) && settings.carryScenes;
}

/** The not-done rows (detail blocks included) of a session body's Scenes
 * section. Done flags never carry — every carried row is a fresh `- [ ]`. */
export function unplayedScenes(priorBody: string): TaskRow[] {
	return parseTaskBulletSection(sectionContent(priorBody, "Scenes"))
		.rows.filter((row) => !row.done)
		.map((row) => ({ ...row, done: false }));
}

/** Rendered Scenes section content to seed the next session with ("" when
 * nothing is left unplayed). */
export function carryScenesContent(priorBody: string): string {
	return renderTaskBulletRows(unplayedScenes(priorBody));
}

/** "Bring over unplayed" for an existing session: its Scenes section with the
 * prior body's unplayed rows added, minus any whose text it already has
 * (trimmed, case-insensitive), so pressing it twice never duplicates. What the
 * section already says is left as it is. Null when it isn't a list. */
export function bringOverScenes(section: string, priorBody: string): { section: string; added: number } | null {
	return addScenes(section, unplayedScenes(priorBody));
}

/** The same for any `scenes`; `isSame` says when one is there already. */
export function addScenes(
	section: string,
	scenes: readonly TaskRow[],
	isSame: (a: TaskRow, b: TaskRow) => boolean = isSameText
): { section: string; added: number } | null {
	const { rows, malformed } = parseTaskBulletSection(section);
	if (malformed) return null;
	const missing = scenes.filter((scene) => !rows.some((row) => isSame(row, scene)));
	return { section: missing.length > 0 ? appendTaskRows(section, missing) : section, added: missing.length };
}

/** Scenes have no ids: they are the same if they say the same. */
export function isSameText(a: { text: string }, b: { text: string }): boolean {
	return a.text.trim().toLowerCase() === b.text.trim().toLowerCase();
}

/** The session just before `session`, going by their numbers. */
export function sessionBefore(sessions: readonly SessionModel[], session: SessionModel): SessionModel | null {
	return latestSession(sessions.filter((s) => s.path !== session.path && s.session < session.session));
}

/** The session scene carry-over reads from: highest session number, same
 * tie-break as secret carry-over (later `date`, then later `path`). */
export function latestSession(sessions: readonly SessionModel[]): SessionModel | null {
	let best: SessionModel | null = null;
	for (const s of sessions) {
		if (
			!best ||
			s.session > best.session ||
			(s.session === best.session &&
				((s.date ?? "").localeCompare(best.date ?? "") > 0 ||
					((s.date ?? "") === (best.date ?? "") && s.path.localeCompare(best.path) > 0)))
		) {
			best = s;
		}
	}
	return best;
}
