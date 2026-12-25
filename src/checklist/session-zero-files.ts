import { normalizePath, TFile, type App } from "obsidian";
import { mutateLazyFrontmatter, writeLazyFrontmatter } from "../lib/frontmatter";
import { beginSelfWrite } from "../lib/self-write";
import { readSessionZeroFm, sessionZeroBodyScaffold, writeSessionZeroFm, type SessionZeroFm } from "./session-zero-schema";
import type { CampaignModel } from "../campaigns/types";
import type { CampaignStore } from "../campaigns/campaign-store";

function parentPath(filePath: string): string {
	const idx = filePath.lastIndexOf("/");
	return idx === -1 ? "" : filePath.slice(0, idx);
}

function defaultPath(campaign: CampaignModel): string {
	return normalizePath(`${parentPath(campaign.path)}/Session zero.md`);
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
	return (known && app.vault.getFileByPath(known.path)) ?? app.vault.getFileByPath(defaultPath(campaign));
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

	const file = await app.vault.create(defaultPath(campaign), sessionZeroBodyScaffold());
	const model: SessionZeroFm = { campaign: `[[${campaign.name}]]`, done: [], lines: [], veils: [] };
	await writeLazyFrontmatter(app, file, writeSessionZeroFm(model));
	return file;
}

/**
 * Read the session-zero note's current content for display/parsing (M17) —
 * mirror of `readCampaignBody` (src/campaigns/campaign-files.ts). Empty
 * string when the note can't be found.
 */
export async function readSessionZeroBody(app: App, path: string): Promise<string> {
	const file = app.vault.getFileByPath(path);
	if (!(file instanceof TFile)) return "";
	return app.vault.cachedRead(file);
}

/**
 * Patch the session-zero note at `path` — self-write marked, mirroring
 * `sessions/session-files.ts`'s `patchSessionSecrets`. Silently no-ops if the
 * file is gone or unreadable; callers wrap this in `tryFileOp`.
 *
 * Reads through `mutateLazyFrontmatter`, i.e. off the file's actual current
 * frontmatter inside the `processFrontMatter` callback (M4 fix) — never
 * `metadataCache`, which can lag a just-completed write and otherwise let two
 * quick edits silently undo each other.
 */
export async function patchSessionZero(
	app: App,
	path: string,
	mutate: (fm: SessionZeroFm) => SessionZeroFm
): Promise<void> {
	const file = app.vault.getFileByPath(path);
	if (!(file instanceof TFile)) return;

	const done = beginSelfWrite(path);
	try {
		await mutateLazyFrontmatter(app, file, (current) => {
			const fm = readSessionZeroFm(current);
			if (!fm) return null;
			return writeSessionZeroFm(mutate(fm));
		});
	} finally {
		done();
	}
}
