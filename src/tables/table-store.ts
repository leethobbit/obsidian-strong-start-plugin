import { Component, Notice, TFile, type App } from "obsidian";
import { CORE_TABLES } from "../content";
import { stripFrontmatter } from "../lib/body-split";
import { lazyFromText, patchLazyFrontmatter } from "../lib/frontmatter";
import { tryFileOp } from "../lib/notify";
import { asciiSlug, slugify } from "../lib/slug";
import { GENERATOR_CODEC, readGeneratorFm, type GeneratorFm } from "../generators/generator-schema";
import { ownGenerator } from "../generators/own";
import type { Generator } from "../generators/types";
import { linkTargets } from "../sessions/link-list";
import { parseDice } from "./dice";
import { namedTable, packOf } from "./packs";
import { parseUserTableBody } from "./parse-user-table";
import { STEP_TABLES } from "./pack-schema";
import { buildRegistry } from "./registry";
import { placeholders } from "./roll";
import { readTableFm, TABLE_CODEC } from "./table-schema";
import type { CampaignStore } from "../campaigns/campaign-store";
import type { RollTable, TableRow } from "./types";

const RETRY_MS = 5000;

interface CacheEntry {
	mtime: number;
	table: RollTable;
	/** It is a generator, not a table: what is in `table` is its name, place and
	 * lines. */
	generator?: GeneratorFm;
}

/**
 * Reads the GM's own tables and generators, which are written the same way.
 *
 * Builds the user half of the rolling registry from the campaign store's
 * indexed `type: table` notes (AGENTS.md "User tables shadow core tables by
 * id — that IS the customization mechanism"). Table bodies are read with
 * `vault.cachedRead` (async) and parsed with `parse-user-table.ts`; parses
 * are cached by path + mtime so a `metadataCache` notification that didn't
 * touch a table note's body (or touched an unrelated note) never re-reads
 * anything. `ensureFresh()` is the only place that actually reparses. Which
 * pack a table is in is worked out each time instead: a pack note that comes,
 * goes or moves changes that for notes that stay as they are.
 *
 * Constructed and `addChild`-ed by the plugin alongside `CampaignStore`
 * inside `onLayoutReady`. The plugin calls `ensureFresh()` once up front (the
 * campaign store's own initial scan already ran by then, so its `subscribe`
 * callback here would otherwise miss it) and again on every campaign-store
 * notification; `setOnRefresh` is how it learns a reparse actually changed
 * something and should rebuild `plugin.tables`.
 */
export class TableStore extends Component {
	private readonly cache = new Map<string, CacheEntry>();
	private onRefresh: (() => void) | null = null;
	/** In-flight `refreshNow()` — see `ensureFresh` for the coalescing rule. */
	private inflight: Promise<boolean> | null = null;
	private rerunRequested = false;
	/** Notes that can't be read right now. */
	private readonly unreadable = new Set<string>();
	private retryTimer: number | null = null;

	constructor(
		private readonly app: App,
		private readonly campaignStore: CampaignStore
	) {
		super();
	}

	onload(): void {
		this.register(
			this.campaignStore.subscribe(() => {
				void this.ensureFresh();
			})
		);
		this.registerEvent(
			this.app.vault.on("rename", (file, oldPath) => {
				if (file instanceof TFile) void this.keepId(file, oldPath);
			})
		);
		this.register(() => this.cancelRetry());
	}

	/**
	 * A table goes by its note's name unless the note says otherwise, so a
	 * rename would break every `{{old-name}}` in other tables and in generators,
	 * and a pack that names it for a step. If there are any, write the old id into the note. Not
	 * for a built-in's id: renaming is how a GM gets the built-in back.
	 */
	private async keepId(file: TFile, oldPath: string): Promise<void> {
		const oldName = oldPath.slice(oldPath.lastIndexOf("/") + 1).replace(/\.md$/, "");
		const renamed = this.userTables().find(({ path }) => path === oldPath);
		const id = renamed?.id;
		if (id === undefined || id !== slugify(oldName) || id === slugify(file.basename)) return;
		const names = new Set([id, asciiSlug(oldName)]);
		if (CORE_TABLES.some((table) => names.has(table.id))) return;
		// As in a campaign that uses its pack: two packs can both have that name.
		const registry = buildRegistry(CORE_TABLES, this.userTables(), undefined, () => (renamed?.pack === undefined ? [] : [renamed.pack]));
		// {{d20}} is dice and never meant this table; {{d20 1}} did.
		const isInBraces = [...this.cache.values()].some(({ table }) =>
			table.rows.some((row) => placeholders(row.text).some((name) => parseDice(name) === null && registry.get(name, table)?.path === oldPath))
		);
		const isForStep = this.campaignStore
			.packNotes()
			.some((note) => STEP_TABLES.some((what) => namedTable([note], what, registry)?.path === oldPath));
		// Of two tables with one name the second goes by another id ("encounters-2").
		const calledSoFar = registry.all().find(({ path }) => path === oldPath)?.id ?? id;
		if (calledSoFar === slugify(file.basename) || !(isInBraces || isForStep) || this.linksTo(file, [oldName, file.basename])) return;
		await tryFileOp(
			() => patchLazyFrontmatter(this.app, file.path, TABLE_CODEC, (fm) => ({ ...fm, tableId: fm.tableId ?? calledSoFar })),
			`Couldn't save the old id of "${file.basename}": tables, generators and packs that name {{${calledSoFar}}} won't find it.`
		);
	}

	/** Obsidian is still about to update links to the renamed note, by their
	 * position. If this note has one itself, a new line above it would make
	 * Obsidian write over the wrong text. */
	private linksTo(file: TFile, names: readonly string[]): boolean {
		const { links = [], embeds = [] } = this.app.metadataCache.getFileCache(file) ?? {};
		const slugs = names.map(slugify);
		return [...links, ...embeds].some(({ link }) =>
			linkTargets(link).some((target) => slugs.includes(slugify(target.slice(target.lastIndexOf("/") + 1))))
		);
	}

	/** Fires after a `ensureFresh()` call whose result actually changed the
	 * tables or generators (added/removed/edited) — never on a no-op reparse. */
	setOnRefresh(cb: () => void): void {
		this.onRefresh = cb;
	}

	userTables(): RollTable[] {
		return [...this.cache.values()].filter(({ generator }) => !generator).map(({ table }) => table);
	}

	/** The GM's own generators and those of all packs, by name. */
	generators(): Generator[] {
		return [...this.cache.values()]
			.flatMap(({ table, generator }) => (generator ? [ownGenerator(table, generator)] : []))
			.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }) || (a.id < b.id ? -1 : 1));
	}

	/** What the editor of a generator starts with. */
	generatorNote(path: string): (GeneratorFm & { path: string; name: string; rows: TableRow[] }) | null {
		const { table, generator } = this.cache.get(path) ?? {};
		return table && generator ? { path, name: table.name, rows: table.rows, ...generator } : null;
	}

	/** Re-read every currently-indexed table or generator note whose mtime moved
	 * since the last read (or that's new), and drop anything no longer indexed.
	 * Returns true if anything changed at all.
	 *
	 * Coalesced: the scan awaits `cachedRead` per note, so two overlapping
	 * runs could interleave (run A re-inserting a cache entry for a path run
	 * B just deleted — a removed table briefly resurrecting). A call that
	 * lands mid-scan queues exactly one re-run after the current one settles
	 * instead of racing it. */
	async ensureFresh(): Promise<boolean> {
		if (this.inflight) {
			this.rerunRequested = true;
			return this.inflight;
		}
		this.inflight = this.refreshNow().finally(() => {
			this.inflight = null;
			if (this.rerunRequested) {
				this.rerunRequested = false;
				void this.ensureFresh();
			}
		});
		return this.inflight;
	}

	private async refreshNow(): Promise<boolean> {
		const notes = this.campaignStore.rollNotes();
		const packsBefore = this.campaignStore.packs();
		const seenPaths = new Set<string>();
		const toldOf = new Set(this.unreadable);
		let changed = false;

		for (const note of notes) {
			seenPaths.add(note.path);
			const mtime = note.file.stat.mtime;
			const cached = this.cache.get(note.path);
			if (cached && cached.mtime === mtime) continue;

			const raw = await this.read(note.file);
			if (raw === null) continue; // what it said before stands
			// Not `note.fm`: the metadata cache can be a moment behind the text,
			// and this entry is kept until the note changes again.
			const lazy = lazyFromText(raw) ?? note.fm;
			const generator = lazy.type === GENERATOR_CODEC.type ? (readGeneratorFm(lazy) ?? undefined) : undefined;
			const fm = generator ? null : readTableFm(lazy);
			const id = fm?.tableId ?? slugify(note.file.basename);
			const rows = parseUserTableBody(stripFrontmatter(raw), generator && "list");

			const table: RollTable = {
				id,
				name: note.file.basename,
				source: "user",
				category: fm?.category,
				rows,
				path: note.path,
				pack: packOf(packsBefore, note.path),
			};
			this.cache.set(note.path, { mtime, table, generator });
			changed = true;
		}

		for (const path of [...this.cache.keys()]) {
			if (!seenPaths.has(path)) {
				this.cache.delete(path);
				changed = true;
			}
		}

		// Also the notes that weren't read again, and packs that came meanwhile.
		const packs = this.campaignStore.packs();
		for (const [path, entry] of [...this.cache]) {
			const pack = packOf(packs, path);
			if (pack === entry.table.pack) continue;
			this.cache.set(path, { ...entry, table: { ...entry.table, pack } });
			changed = true;
		}

		for (const path of this.unreadable) if (!seenPaths.has(path)) this.unreadable.delete(path);
		this.report(notes.filter(({ path }) => this.unreadable.has(path) && !toldOf.has(path)));
		this.cancelRetry();
		if (this.unreadable.size > 0) this.retryTimer = window.setTimeout(() => void this.ensureFresh(), RETRY_MS);

		if (changed) this.onRefresh?.();
		return changed;
	}

	/** Null if it can't be read: still in the cloud, or locked. The other notes
	 * don't wait for it. */
	private async read(file: TFile): Promise<string | null> {
		try {
			const text = await this.app.vault.cachedRead(file);
			this.unreadable.delete(file.path);
			return text;
		} catch (error) {
			if (this.unreadable.has(file.path)) return null;
			this.unreadable.add(file.path);
			console.error(`Strong Start: couldn't read ${file.path}`, error);
			return null;
		}
	}

	/** Once per note, and one notice for all of them: a whole folder can be
	 * still in the cloud. */
	private report(notes: ReadonlyArray<{ file: TFile; type: string }>): void {
		if (notes.length === 0) return;
		const kinds = [...new Set(notes.map(({ type }) => type))].sort().reverse(); // tables first
		const what = notes.length === 1 ? `the ${kinds[0]} "${notes[0].file.basename}"` : `${notes.length} ${kinds.map((kind) => `${kind}s`).join(" and ")}`;
		new Notice(`Couldn't read ${what}. Trying again every few seconds.`);
	}

	private cancelRetry(): void {
		if (this.retryTimer !== null) window.clearTimeout(this.retryTimer);
		this.retryTimer = null;
	}
}
