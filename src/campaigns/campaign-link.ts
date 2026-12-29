import { Notice, type App, type TFile } from "obsidian";
import { asLazy, patchLazyFrontmatter, type LazyCodec } from "../lib/frontmatter";
import { readLink } from "../lib/lazy-list";
import { noteLink, packLink, resolveLink } from "../lib/note-link";
import { linkTargets } from "../sessions/link-list";
import { sortPacks } from "../tables/packs";
import { CAMPAIGN_CODEC } from "./campaign-schema";

// Which campaign a note belongs to. SCHEMA.md: the link in `campaign` says so,
// but a name can fit more than one note: a location named after its campaign,
// or two campaigns called the same. A campaign's links to its packs are the
// same: the campaign can be named after the game, and so can the pack.

/** Where the plugin puts a campaign's notes, below the campaign's own folder. */
const CAMPAIGN_SUBFOLDER = /^(Sessions|PCs|NPCs|Locations|Quests|Monsters)\//i;

const folded = (path: string): string => path.replace(/^\/|\.md$/gi, "").toLowerCase();
const folderOf = (path: string): string => path.slice(0, path.lastIndexOf("/") + 1);
const lastPart = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

/**
 * Path of the campaign, or pack, that `link`, in the note at `sourcePath`,
 * names. Only `among` (paths) count, and of those with one name the one whose
 * folder the note is in.
 */
function noteNamed(app: App, among: readonly string[], link: string, sourcePath: string): string | null {
	const dest = resolveLink(app, link, sourcePath)?.path;
	return fitting(among, linkTargets(link), sourcePath, dest) ?? (dest !== undefined && among.includes(dest) ? dest : null);
}

/** `dest`: where Obsidian says that the link leads. */
function fitting(among: readonly string[], targets: readonly string[], sourcePath: string, dest: string | undefined): string | null {
	for (const wanted of targets.map(folded)) {
		if (wanted.length === 0) continue;
		if (wanted.includes("/")) {
			const exact = among.find((path) => folded(path) === wanted);
			if (exact !== undefined) return exact;
		}
		const named = among.filter((path) => `/${folded(path)}`.endsWith(`/${wanted}`));
		if (named.length === 0) continue;
		const around = named.filter((path) => sourcePath.startsWith(folderOf(path)));
		if (named.length > 1 && around.length > 0) return around.reduce((a, b) => (folderOf(b).length > folderOf(a).length ? b : a));
		return named.find((path) => path === dest) ?? named[0];
	}
	return null;
}

/** `noteNamed` for a campaign. A path goes stale when a folder is renamed
 * outside Obsidian; the name at its end still holds. */
export function campaignNamed(app: App, campaigns: readonly string[], link: string, sourcePath: string): string | null {
	return noteNamed(app, campaigns, link, sourcePath) ?? namedAtEnd(app, campaigns, link, sourcePath);
}

/** `noteNamed` for a pack. A path that leads to no pack is one that is missing:
 * many can be called "Pack", and a wrong guess would swap tables without a word.
 * Only a path to a campaign, or to a note of one, is Obsidian's: it took the
 * name for that note, and wrote its path when a third of that name was renamed. */
export function packNamed(app: App, packs: readonly string[], link: string, sourcePath: string): string | null {
	const found = noteNamed(app, packs, link, sourcePath);
	if (found !== null) return found;
	const note = resolveLink(app, link, sourcePath);
	const lazy = note && asLazy(app.metadataCache.getFileCache(note)?.frontmatter);
	return lazy?.type === "campaign" || readLink(lazy?.campaign) !== null ? namedAtEnd(app, packs, link, sourcePath) : null;
}

/** By the name at the end of a link's path alone. */
function namedAtEnd(app: App, among: readonly string[], link: string, sourcePath: string): string | null {
	const names = linkTargets(link)
		.filter((path) => path.includes("/"))
		.map(lastPart);
	return fitting(among, names, sourcePath, resolveLink(app, link, sourcePath)?.path);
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
 * one. The same goes for a campaign's links to its packs. `andThen` is for what
 * has to be renamed along with the note.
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

interface MisreadLink {
	note: TFile;
	type: string;
	/** The campaign or pack that it means. */
	means: TFile;
	/** For a pack: its place in the campaign's list, what it said there, and the
	 * note that Obsidian takes it for. */
	entry?: { at: number; link: string; dest: TFile };
}

/** The links to campaigns that Obsidian takes for a link to `file` though they
 * mean another note, or the other way round, and all the links to packs that it
 * takes for another note: it writes that note's path when any note of the name
 * is renamed, which only a campaign link survives (`campaignNamed`). */
function misreadLinks(app: App, file: TFile): MisreadLink[] {
	const notes = app.vault.getMarkdownFiles().map((note) => ({ note, lazy: asLazy(app.metadataCache.getFileCache(note)?.frontmatter) }));
	const ofType = (type: string): Map<string, TFile> => new Map(notes.filter(({ lazy }) => lazy?.type === type).map(({ note }) => [note.path, note]));
	const campaigns = ofType("campaign");
	const packs = ofType("pack");
	const campaignPaths = [...campaigns.keys()];
	const packPaths = sortPacks([...packs.keys()]);

	return notes.flatMap(({ note, lazy }) => {
		const type = lazy?.type;
		if (typeof type !== "string") return [];
		// Obsidian cuts a link at `#`, whatever the note is called.
		const takenFor = (link: string): TFile | null => app.metadataCache.getFirstLinkpathDest(linkTargets(link).at(-1) ?? "", note.path);
		if (type === "campaign") {
			return (CAMPAIGN_CODEC.read(lazy)?.packs ?? []).flatMap((link, at) => {
				const means = packs.get(packNamed(app, packPaths, link, note.path) ?? "");
				const dest = takenFor(link);
				return means && dest && dest !== means ? [{ note, type, means, entry: { at, link, dest } }] : [];
			});
		}
		const link = readLink(lazy?.campaign);
		const means = link === null ? undefined : campaigns.get(campaignNamed(app, campaignPaths, link, note.path) ?? "");
		if (link === null || !means) return [];
		// One without quotes is no link at all to Obsidian.
		const dest = typeof lazy?.campaign === "string" ? takenFor(link) : null;
		return dest !== means && (means === file || dest === file) ? [{ note, type, means }] : [];
	});
}

async function relink(app: App, links: readonly MisreadLink[]): Promise<void> {
	const failed = new Set<string>();
	for (const { note, type, means, entry } of links) {
		// The list can have changed since Obsidian read it, by a sync for example.
		// The entry says what it did, or the new name that Obsidian gave it.
		const isEntry = (link: string, at: number): boolean =>
			at === entry?.at && (link === entry.link || linkTargets(link).some((target) => folded(lastPart(target)) === folded(entry.dest.basename)));
		try {
			if (entry === undefined) await patchLazyFrontmatter(app, note.path, campaignLinkCodec(type), () => ({ campaign: noteLink(app, means) }));
			else {
				await patchLazyFrontmatter(app, note.path, CAMPAIGN_CODEC, (fm) => ({
					...fm,
					packs: fm.packs.map((link, at) => (isEntry(link, at) ? packLink(app, means) : link)),
				}));
			}
		} catch (error) {
			console.error(`Strong Start: couldn't update the link to ${means.path} in ${note.path}`, error);
			failed.add(note.basename);
		}
	}
	if (failed.size > 0) new Notice(`Renamed, but the link to its campaign or pack couldn't be updated in "${[...failed].join('", "')}".`);
}

/** Just the campaign link, which all types but `campaign`, `table`, `card` and `pack` have. */
function campaignLinkCodec(type: string): LazyCodec<{ campaign: unknown }> {
	return { type, read: (fm) => ({ campaign: (fm as { campaign?: unknown }).campaign }), write: (model) => ({ ...model }) };
}
