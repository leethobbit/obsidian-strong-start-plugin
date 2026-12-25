import { normalizePath, type App, type TFile } from "obsidian";
import { currentPath } from "../lib/find-note";
import { createLazyNote, lazyFromText, patchLazyFrontmatter } from "../lib/frontmatter";
import { beginSelfWrite } from "../lib/self-write";
import {
	readSessionZeroFm,
	SESSION_ZERO_CODEC,
	sessionZeroBodyScaffold,
	writeSessionZeroFm,
	type SessionZeroFm,
} from "./session-zero-schema";
import type { CampaignModel } from "../campaigns/types";
import type { CampaignStore } from "../campaigns/campaign-store";

function parentPath(filePath: string): string {
	const idx = filePath.lastIndexOf("/");
	return idx === -1 ? "" : filePath.slice(0, idx);
}

/** `<campaign folder>/Session zero.md`, unless that note belongs to another
 * campaign kept in the same folder: its lines and veils are not ours to show,
 * let alone to change. */
function defaultPath(campaign: CampaignModel, store: CampaignStore): string {
	const folder = parentPath(campaign.path);
	const path = normalizePath(`${folder}/Session zero.md`);
	const taken = store.campaigns().some((other) => other.path !== campaign.path && store.sessionZeroOf(other.path)?.path === path);
	return taken ? normalizePath(`${folder}/Session zero (${campaign.name}).md`) : path;
}

/**
 * `campaign`'s session-zero note: the one the store knows, else whatever is at
 * the fixed default path `<campaign folder>/Session zero.md` (SCHEMA.md: one
 * per campaign). The store can't link a note that has no plugin frontmatter or
 * whose campaign link is broken, but that note is still the one every write
 * goes to, so its text must be shown rather than an empty editor.
 */
export function findSessionZeroNote(app: App, campaign: CampaignModel, store: CampaignStore): TFile | null {
	const known = store.sessionZeroOf(campaign.path);
	return (known && app.vault.getFileByPath(known.path)) ?? app.vault.getFileByPath(defaultPath(campaign, store));
}

/**
 * `findSessionZeroNote`, or create one at the default path with a blank fm +
 * scaffolded body. Mirrors `createNextSession`'s create-if-absent shape, minus
 * the numbering (there's only ever one). Callers are UI entry points and
 * should wrap this in `tryFileOp`.
 */
export async function ensureSessionZeroNote(app: App, campaign: CampaignModel, store: CampaignStore): Promise<TFile> {
	const existing = findSessionZeroNote(app, campaign, store);
	if (existing) return existing;

	return createLazyNote(app, defaultPath(campaign, store), writeSessionZeroFm(emptySessionZero(campaign)), sessionZeroBodyScaffold());
}

/** The session-zero note's text as the file has it now; empty if there is none. */
export async function readSessionZeroBody(app: App, path: string): Promise<string> {
	const file = app.vault.getFileByPath(path);
	return file ? app.vault.cachedRead(file) : "";
}

/** Where `campaign`'s session-zero note is, or will be created. */
export function sessionZeroPath(app: App, campaign: CampaignModel, store: CampaignStore): string {
	return findSessionZeroNote(app, campaign, store)?.path ?? defaultPath(campaign, store);
}

function emptySessionZero(campaign: CampaignModel): SessionZeroFm {
	return { campaign: `[[${campaign.name}]]`, done: [], lines: [], veils: [] };
}

/** The checklist and safety lists in the note's text, including a note whose
 * campaign link is broken: a line or veil must never be hidden by that. */
export function sessionZeroFrom(text: string, campaign: CampaignModel): SessionZeroFm {
	const empty = emptySessionZero(campaign);
	const lazy = lazyFromText(text);
	if (lazy === null || (lazy.type !== undefined && lazy.type !== SESSION_ZERO_CODEC.type)) return empty;
	return readSessionZeroFm({ ...lazy, campaign: empty.campaign }) ?? empty;
}

/** Apply one edit to the session-zero note's plugin data
 * (`patchLazyFrontmatter`), marked as the plugin's own write. A note the store
 * couldn't link to `campaign` is linked again. Returns the note as it now
 * stands. */
export async function patchSessionZero(
	app: App,
	path: string,
	campaign: CampaignModel,
	store: CampaignStore,
	change: (fm: SessionZeroFm) => SessionZeroFm
): Promise<SessionZeroFm> {
	const link = { campaign: `[[${campaign.name}]]` };
	const linked = store.sessionZeroOf(campaign.path)?.path === path;
	const done = beginSelfWrite(currentPath(app, path));
	try {
		return await patchLazyFrontmatter(
			app,
			path,
			SESSION_ZERO_CODEC,
			(fm) => (linked ? change(fm) : { ...change(fm), ...link }),
			link
		);
	} finally {
		done();
	}
}
