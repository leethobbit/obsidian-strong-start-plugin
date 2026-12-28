import { Notice, type App, type TFile } from "obsidian";
import { asLazy, patchLazyFrontmatter, type LazyCodec } from "../lib/frontmatter";
import { readLink } from "../lib/lazy-list";
import { noteLink, resolveLink } from "../lib/note-link";
import { linkTargets } from "../sessions/link-list";

// Which campaign a note belongs to. SCHEMA.md: the link in `campaign` says so,
// but a name can fit more than one note: a location named after its campaign,
// or two campaigns called the same.

/** Where the plugin puts a campaign's notes, below the campaign's own folder. */
const CAMPAIGN_SUBFOLDER = /^(Sessions|PCs|NPCs|Locations|Quests|Monsters)\//i;

const folded = (path: string): string => path.replace(/^\/|\.md$/gi, "").toLowerCase();
const folderOf = (path: string): string => path.slice(0, path.lastIndexOf("/") + 1);
const lastPart = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

/**
 * Path of the campaign that `link`, in the note at `sourcePath`, names. Only
 * `campaigns` (paths) count, and among those of one name the one whose folder
 * the note is in.
 */
export function campaignNamed(app: App, campaigns: readonly string[], link: string, sourcePath: string): string | null {
	const targets = linkTargets(link);
	const dest = resolveLink(app, link, sourcePath)?.path;
	const fitting = (target: string): string | null => {
		const wanted = folded(target);
		if (wanted.length === 0) return null;
		if (wanted.includes("/")) {
			const exact = campaigns.find((path) => folded(path) === wanted);
			if (exact !== undefined) return exact;
		}
		const named = campaigns.filter((path) => `/${folded(path)}`.endsWith(`/${wanted}`));
		if (named.length <= 1) return named[0] ?? null;
		const around = named.filter((path) => sourcePath.startsWith(folderOf(path)));
		if (around.length > 0) return around.reduce((a, b) => (folderOf(b).length > folderOf(a).length ? b : a));
		return named.find((path) => path === dest) ?? named[0];
	};

	for (const target of targets) {
		const found = fitting(target);
		if (found !== null) return found;
	}
	if (dest !== undefined && campaigns.includes(dest)) return dest;
	// A path goes stale when a folder is renamed outside Obsidian; the name at
	// its end still holds.
	for (const target of targets.filter((path) => path.includes("/"))) {
		const found = fitting(lastPart(target));
		if (found !== null) return found;
	}
	return null;
}

/** The campaign whose notes are kept where `sourcePath` is: for a note whose
 * link leads to no campaign at all. Null if that isn't clear. */
export function campaignAround(campaigns: readonly string[], sourcePath: string): string | null {
	const around = campaigns.filter((path) => {
		const folder = folderOf(path);
		if (path === sourcePath || !sourcePath.startsWith(folder)) return false;
		const rest = sourcePath.slice(folder.length);
		return !rest.includes("/") || CAMPAIGN_SUBFOLDER.test(rest);
	});
	return around.length === 1 ? around[0] : null;
}

/**
 * Rename a note, links to it included, and keep every note in its campaign.
 * Obsidian updates links by the name alone: with a location Mill in the
 * campaign Mill, `campaign: "[[Mill]]"` can be the location to it, and would
 * follow the location to its new name, or stay behind when the campaign gets
 * one. `andThen` is for what has to be renamed along with the note.
 *
 * The links are put right afterwards, never in between: Obsidian replaces links
 * by their position in the note, so a note that changes meanwhile gets damaged.
 */
export async function renameNote(app: App, file: TFile, newPath: string, andThen?: () => Promise<void>): Promise<void> {
	const oldPath = file.path;
	const misread = misreadLinks(app, file);
	try {
		await app.fileManager.renameFile(file, newPath);
		await andThen?.();
	} finally {
		if (file.path !== oldPath) await relink(app, misread);
	}
}

interface CampaignMember {
	note: TFile;
	type: string;
	campaign: TFile;
}

/** The notes with a campaign link that Obsidian takes for a link to `file`
 * though it means another note, or the other way round. One without quotes is
 * no link at all to Obsidian. */
function misreadLinks(app: App, file: TFile): CampaignMember[] {
	const notes = app.vault.getMarkdownFiles().map((note) => ({ note, lazy: asLazy(app.metadataCache.getFileCache(note)?.frontmatter) }));
	const campaigns = new Map(notes.filter(({ lazy }) => lazy?.type === "campaign").map(({ note }) => [note.path, note]));
	const paths = [...campaigns.keys()];

	return notes.flatMap(({ note, lazy }) => {
		const link = readLink(lazy?.campaign);
		if (typeof lazy?.type !== "string" || link === null) return [];
		const campaign = campaigns.get(campaignNamed(app, paths, link, note.path) ?? "");
		// Obsidian cuts a link at `#`, whatever the note is called.
		const dest = typeof lazy.campaign === "string" ? app.metadataCache.getFirstLinkpathDest(linkTargets(link).at(-1) ?? "", note.path) : null;
		if (!campaign || dest === campaign || (campaign !== file && dest !== file)) return [];
		return [{ note, type: lazy.type, campaign }];
	});
}

async function relink(app: App, members: readonly CampaignMember[]): Promise<void> {
	const failed: string[] = [];
	for (const { note, type, campaign } of members) {
		try {
			await patchLazyFrontmatter(app, note.path, campaignLinkCodec(type), () => ({ campaign: noteLink(app, campaign) }));
		} catch (error) {
			console.error(`Strong Start: couldn't update the campaign link in ${note.path}`, error);
			failed.push(note.basename);
		}
	}
	if (failed.length > 0) new Notice(`Renamed, but the link to the campaign couldn't be updated in "${failed.join('", "')}".`);
}

/** Just the campaign link, which all types but `campaign` and `table` have. */
function campaignLinkCodec(type: string): LazyCodec<{ campaign: unknown }> {
	return { type, read: (fm) => ({ campaign: (fm as { campaign?: unknown }).campaign }), write: (model) => ({ ...model }) };
}
