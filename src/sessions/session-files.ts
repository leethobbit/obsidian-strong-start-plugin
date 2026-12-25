import { Notice, normalizePath, TFile, type App } from "obsidian";
import { renameNote } from "../campaigns/campaign-link";
import { currentPath } from "../lib/find-note";
import { createLazyNote, lazyFromText, patchLazyFrontmatter } from "../lib/frontmatter";
import { ensureFolder, freeNotePath, parentPath } from "../lib/new-note";
import { campaignLink } from "../lib/note-link";
import { beginSelfWrite } from "../lib/self-write";
import { toSafeFilename } from "../lib/slug";
import { replaceSection } from "../lib/sections";
import { carryForward, laterCopies } from "./carryover";
import { autoCarryScenes, carryScenesContent, latestSession } from "./scene-carryover";
import { readSessionFm, SESSION_CODEC, sessionBodyScaffold, writeSessionFm, type SessionFm } from "./session-schema";
import type { Secret, SessionModel } from "./types";
import type { CampaignModel } from "../campaigns/types";
import type { CampaignStore } from "../campaigns/campaign-store";
import type { LazyCampaignPluginSettings } from "../settings/settings";

/**
 * Create the next-numbered session note for `campaign` (number = highest
 * existing session + 1, or 1 if there are none yet) and return the file.
 *
 * Session paths are always `<campaign folder>/Sessions/`, a fixed subfolder
 * name (AGENTS.md).
 *
 * Secrets seed from `carryForward(existing)` (src/sessions/carryover.ts) —
 * every existing session is necessarily "prior" to the one being created.
 * With `autoCarryScenes(settings)`, Scenes seed from the latest session's
 * unplayed rows (src/sessions/scene-carryover.ts).
 */
export async function createNextSession(
	app: App,
	settings: LazyCampaignPluginSettings,
	campaign: CampaignModel,
	store: CampaignStore
): Promise<TFile> {
	const existing = store.sessionsOf(campaign.path);
	const nextNumber = existing.length > 0 ? Math.max(...existing.map((s) => s.session)) + 1 : 1;

	const folder = await ensureFolder(app, normalizePath(`${parentPath(campaign.path)}/Sessions`));
	const name = `Session ${nextNumber}`;
	const filePath = freeNotePath(app, folder, name, `${name} (${toSafeFilename(campaign.name)})`);
	if (filePath !== `${folder}/${name}.md`) {
		// The note in the way can be this very session: just made by a second
		// click, or synced a moment ago, and not in the store yet. One with
		// another number is an older session that was renumbered.
		const inTheWay = app.vault.getFileByPath(`${folder}/${name}.md`);
		const lazy = inTheWay && lazyFromText(await app.vault.read(inTheWay));
		const fm = lazy && lazy.type === SESSION_CODEC.type ? readSessionFm(lazy) : null;
		if (inTheWay && fm?.session === nextNumber && store.campaignOf(fm.campaign, inTheWay.path) === campaign.path) return inTheWay;
		new Notice(`There already is another note called "${name}", so this one is "${filePath.slice(folder.length + 1, -3)}".`);
	}

	let body = sessionBodyScaffold();
	if (autoCarryScenes(settings)) {
		const carried = await carriedScenes(app, existing);
		if (carried.length > 0) body = replaceSection(body, "Scenes", carried);
	}

	const model: SessionFm = {
		campaign: campaignLink(app, campaign),
		session: nextNumber,
		// Local date, not toISOString (UTC): a GM prepping in the evening
		// should not get tomorrow's date on the session.
		date: localIsoDate(),
		status: "prep",
		stepsDone: [],
		secrets: carryForward(existing),
		npcs: [],
		locations: [],
		monsters: [],
	};
	return createLazyNote(app, filePath, writeSessionFm(model), body);
}

/** Rendered unplayed scenes from the latest existing session, or "" if there
 * is none (or its note is gone). Reads the file itself, not `metadataCache` —
 * the body isn't cached there, and a just-checked scene must not carry. */
async function carriedScenes(app: App, existing: readonly SessionModel[]): Promise<string> {
	const latest = latestSession(existing);
	if (!latest) return "";
	const file = app.vault.getFileByPath(latest.path);
	if (!(file instanceof TFile)) return "";
	return carryScenesContent(await app.vault.read(file));
}

function localIsoDate(): string {
	const now = new Date();
	const month = String(now.getMonth() + 1).padStart(2, "0");
	const day = String(now.getDate()).padStart(2, "0");
	return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * Rename a session note's file (docs/plan.md M13): the title is free text per
 * SCHEMA.md — `lazyCampaign.session` (the number) is the stable ordering key,
 * so nothing else needs touching. `renameNote` keeps any wikilinks
 * pointing here updated. Collisions abort with a Notice rather than overwrite.
 */
export async function renameSessionNote(app: App, sessionPath: string, newName: string): Promise<boolean> {
	const file = app.vault.getFileByPath(sessionPath);
	if (!(file instanceof TFile)) return false;

	const safeName = toSafeFilename(newName);
	if (safeName.length === 0) {
		new Notice("Give the session a title first.");
		return false;
	}
	if (safeName === file.basename) return true;

	const newPath = normalizePath(`${parentPath(sessionPath)}/${safeName}.md`);
	if (app.vault.getFileByPath(newPath)) {
		new Notice(`A note named "${safeName}" already exists there.`);
		return false;
	}
	await renameNote(app, file, newPath);
	return true;
}

/** Apply one edit to a session note's plugin data (`patchLazyFrontmatter`),
 * marked as the plugin's own write. Returns the session as it now stands. */
export async function patchSession(app: App, path: string, change: (fm: SessionFm) => SessionFm): Promise<SessionFm> {
	const done = beginSelfWrite(currentPath(app, path));
	try {
		return await patchLazyFrontmatter(app, path, SESSION_CODEC, change);
	} finally {
		done();
	}
}

/** One change to the row of one secret (`secrets-ops.ts`). */
export type SecretChange = (secrets: readonly Secret[], id: string) => Secret[];

/** Apply `change` to secret `id` in the notes at `paths`. Returns the paths
 * where it made a difference, which is what undoing it has to touch. They are
 * added to `changed` one by one: a caller that passes its own list still knows
 * what was changed before a failure, and can pass it again to the next try. */
export async function patchSecretIn(
	app: App,
	paths: readonly string[],
	id: string,
	change: SecretChange,
	changed: string[] = []
): Promise<string[]> {
	for (const path of paths) {
		let differs = false;
		await patchSession(app, path, (fm) => {
			const secrets = change(fm.secrets, id);
			differs = JSON.stringify(secrets) !== JSON.stringify(fm.secrets);
			return { ...fm, secrets };
		});
		if (differs && !changed.includes(path)) changed.push(path);
	}
	return changed;
}

/** `patchSecretIn` for the session at `path` and every later session holding
 * the same secret. The later ones go first: if one can't be written, the
 * session on screen is still unchanged and the GM can try again. */
export function patchSecretFrom(
	app: App,
	sessions: readonly SessionModel[],
	path: string,
	id: string,
	change: SecretChange,
	changed?: string[]
): Promise<string[]> {
	return patchSecretIn(app, [...laterCopies(sessions, currentPath(app, path), id), path], id, change, changed);
}
