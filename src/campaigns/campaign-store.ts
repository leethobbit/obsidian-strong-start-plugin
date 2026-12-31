import { Component, TFile, type App } from "obsidian";
import { asLazy } from "../lib/frontmatter";
import { campaignAround, campaignNamed, packNamed } from "./campaign-link";
import { readCampaignFm } from "./campaign-schema";
import { readSessionFm } from "../sessions/session-schema";
import { readLocationFm, readNpcFm, readPcFm, readQuestFm } from "../roster/entity-schema";
import { readSessionZeroFm } from "../checklist/session-zero-schema";
import { readMonsterFm, type MonsterNoteModel } from "../dnd5e/monster-schema";
import { readPackFm, type PackFm } from "../tables/pack-schema";
import { BuiltInPacks } from "../tables/built-in-packs";
import { builtInId, firstSaid, packOf, sortPacks, type PackNote } from "../tables/packs";
import { cardPlaces, readCardFm, type CardPlace } from "../cards/card-schema";
import { cardsIn, type CardNote, type ShownCard } from "../cards/cards";
import type { CampaignModel } from "./types";
import type { MonsterSource } from "../sessions/note-choice";
import type { SessionModel } from "../sessions/types";
import type { SessionZeroModel } from "../checklist/types";
import type { LocationNoteModel, NpcNoteModel, PcModel, QuestNoteModel } from "../roster/types";

type ManagedType = "campaign" | "session" | "session-zero" | "pc" | "npc" | "location" | "quest" | "monster" | "table" | "generator" | "pack" | "card";

interface IndexedNote {
	path: string;
	file: TFile;
	type: ManagedType;
	fm: Record<string, unknown>;
}

type Subscriber = (changedPaths: Set<string>) => void;

/** What says which packs a campaign uses. */
type PackUser = Pick<CampaignModel, "path" | "packs" | "system" | "dnd5e">;

const LISTED_TIMEOUT_MS = 3000;

/**
 * The observable index of every note carrying a `lazyCampaign` frontmatter
 * key. Discovery is a `metadataCache` scan — never a folder walk.
 *
 * Constructed and `addChild`-ed by the plugin inside `onLayoutReady`, never in
 * `onload`: the initial scan needs `metadataCache` warm (AGENTS.md gotcha:
 * "metadataCache timing at startup").
 */
export class CampaignStore extends Component {
	private readonly app: App;
	private readonly index = new Map<string, IndexedNote>();
	/** Null when it has to be read from the index again. */
	private campaignPaths: string[] | null = null;
	private readonly subscribers = new Set<Subscriber>();
	private initialResolveScanDone = false;

	constructor(
		app: App,
		/** The packs that are in the plugin's code. Here they have paths too, though
		 * there is no note at them (`isBuiltIn`). */
		readonly builtIn = new BuiltInPacks()
	) {
		super();
		this.app = app;
	}

	onload(): void {
		this.scanAll();

		this.registerEvent(
			this.app.metadataCache.on("resolved", () => {
				// The startup resolution pass can complete after this component
				// loaded, so one follow-up full rescan catches anything that
				// wasn't cached yet at `onload`. Later "resolved" firings (big
				// pastes, sync merges) are already covered file-by-file by the
				// "changed" listener below — skipping the O(vault) rescan there
				// keeps large vaults jank-free.
				if (!this.initialResolveScanDone) {
					this.initialResolveScanDone = true;
					this.scanAll();
				}
			})
		);

		this.registerEvent(
			this.app.metadataCache.on("changed", (file) => {
				// Body-only edits matter too: prose is half the datastore
				// (scenes, fronts, session notes), so any change to a note
				// that is — or just stopped being — managed notifies.
				// Subscribers already debounce rebuilds and use the
				// self-write registry to skip their own echoes.
				const wasManaged = this.index.has(file.path);
				const fmChanged = this.indexFile(file);
				if (fmChanged || wasManaged) this.notify(new Set([file.path]));
			})
		);

		this.registerEvent(
			this.app.vault.on("rename", (file, oldPath) => {
				if (!(file instanceof TFile)) return;
				const hadOld = this.forget(oldPath);
				const isManaged = this.indexFile(file);
				if (hadOld || isManaged) this.notify(new Set([oldPath, file.path]));
			})
		);

		this.registerEvent(
			this.app.vault.on("delete", (file) => {
				if (!(file instanceof TFile)) return;
				if (this.forget(file.path)) this.notify(new Set([file.path]));
			})
		);
	}

	private scanAll(): void {
		const changed = new Set<string>();
		for (const file of this.app.vault.getMarkdownFiles()) {
			if (this.indexFile(file)) changed.add(file.path);
		}
		if (changed.size > 0) this.notify(changed);
	}

	/** Re-reads one file's cache into the index. Returns true if the file's
	 * managed state actually changed (became managed, stopped being managed,
	 * or its `lazyCampaign` object changed) — callers use this to decide
	 * whether a notify is warranted. */
	private indexFile(file: TFile): boolean {
		const cache = this.app.metadataCache.getFileCache(file);
		const lazy = asLazy(cache?.frontmatter);
		const type = typeof lazy?.type === "string" ? (lazy.type as ManagedType) : null;

		if (!type || !lazy) {
			return this.forget(file.path);
		}

		const previous = this.index.get(file.path);
		const next: IndexedNote = { path: file.path, file, type, fm: lazy };
		const changed = !previous || previous.type !== next.type || !fmEquals(previous.fm, next.fm);
		this.index.set(file.path, next);
		if (changed) this.campaignPaths = null;
		return changed;
	}

	private forget(path: string): boolean {
		this.campaignPaths = null;
		return this.index.delete(path);
	}

	subscribe(cb: Subscriber): () => void {
		this.subscribers.add(cb);
		return () => {
			this.subscribers.delete(cb);
		};
	}

	/** Settles once the campaign is among `campaigns()`: a note that was just
	 * made is indexed a moment later. Gives up after a few seconds. */
	whenListed(campaignId: string): Promise<void> {
		return new Promise((resolve) => {
			const isListed = (): boolean => this.campaignById(campaignId) !== null;
			if (isListed()) {
				resolve();
				return;
			}
			const finish = (): void => {
				unsubscribe();
				window.clearTimeout(timer);
				resolve();
			};
			const unsubscribe = this.subscribe(() => {
				if (isListed()) finish();
			});
			const timer = window.setTimeout(finish, LISTED_TIMEOUT_MS);
		});
	}

	private notify(changedPaths: Set<string>): void {
		for (const cb of this.subscribers) {
			// One panel failing to draw must not leave the others out of date.
			try {
				cb(changedPaths);
			} catch (error) {
				console.error("Strong Start: a panel couldn't take in a note change", error);
			}
		}
	}

	campaigns(): CampaignModel[] {
		const models: CampaignModel[] = [];
		for (const note of this.index.values()) {
			if (note.type !== "campaign") continue;
			const fm = readCampaignFm(note.fm);
			if (!fm) continue;
			models.push({
				id: fm.id,
				name: note.file.basename,
				path: note.path,
				system: fm.system,
				dnd5e: fm.dnd5e,
				packs: fm.packs,
				hiddenBuiltIns: fm.hiddenBuiltIns,
				status: fm.status,
			});
		}
		return models.sort((a, b) => a.name.localeCompare(b.name));
	}

	campaignById(id: string): CampaignModel | null {
		return this.campaigns().find((c) => c.id === id) ?? null;
	}

	/** Sessions belonging to the campaign note at `campaignPath`, newest first. */
	sessionsOf(campaignPath: string): SessionModel[] {
		const models: SessionModel[] = [];
		for (const note of this.index.values()) {
			if (note.type !== "session") continue;
			const fm = readSessionFm(note.fm);
			if (!fm) continue;
			if (this.campaignOf(fm.campaign, note.path) !== campaignPath) continue;
			models.push({ ...fm, path: note.path });
		}
		return models.sort((a, b) => b.session - a.session);
	}

	/** PC notes (`type: pc`) belonging to `campaignPath`, name-sorted — the
	 * Characters step's roster (prep board step 1). */
	pcsOf(campaignPath: string): PcModel[] {
		const models: PcModel[] = [];
		for (const note of this.index.values()) {
			if (note.type !== "pc") continue;
			const fm = readPcFm(note.fm);
			if (!fm) continue;
			if (this.campaignOf(fm.campaign, note.path) !== campaignPath) continue;
			models.push({
				path: note.path,
				name: note.file.basename,
				campaign: fm.campaign,
				player: fm.player,
				role: fm.role,
				level: fm.level,
			});
		}
		return models.sort((a, b) => a.name.localeCompare(b.name));
	}

	/** NPC notes (`type: npc`) belonging to `campaignPath` — the NPCs step's
	 * typeahead suggestion source. */
	npcNotesOf(campaignPath: string): NpcNoteModel[] {
		const models: NpcNoteModel[] = [];
		for (const note of this.index.values()) {
			if (note.type !== "npc") continue;
			const fm = readNpcFm(note.fm);
			if (!fm) continue;
			if (this.campaignOf(fm.campaign, note.path) !== campaignPath) continue;
			models.push({
				path: note.path,
				name: note.file.basename,
				campaign: fm.campaign,
				role: fm.role,
				location: fm.location,
				status: fm.status,
			});
		}
		return models.sort((a, b) => a.name.localeCompare(b.name));
	}

	/** Location notes (`type: location`) belonging to `campaignPath` — the
	 * Locations step's typeahead suggestion source. */
	locationNotesOf(campaignPath: string): LocationNoteModel[] {
		const models: LocationNoteModel[] = [];
		for (const note of this.index.values()) {
			if (note.type !== "location") continue;
			const fm = readLocationFm(note.fm);
			if (!fm) continue;
			if (this.campaignOf(fm.campaign, note.path) !== campaignPath) continue;
			models.push({ path: note.path, name: note.file.basename, campaign: fm.campaign });
		}
		return models.sort((a, b) => a.name.localeCompare(b.name));
	}

	/** Quest notes (`type: quest`) belonging to `campaignPath` — the Home /
	 * World panel's quest group (M17). Open quests sort before done ones,
	 * name-sorted within each. */
	questsOf(campaignPath: string): QuestNoteModel[] {
		const models: QuestNoteModel[] = [];
		for (const note of this.index.values()) {
			if (note.type !== "quest") continue;
			const fm = readQuestFm(note.fm);
			if (!fm) continue;
			if (this.campaignOf(fm.campaign, note.path) !== campaignPath) continue;
			models.push({ path: note.path, name: note.file.basename, campaign: fm.campaign, status: fm.status });
		}
		return models.sort((a, b) =>
			a.status === b.status ? a.name.localeCompare(b.name) : a.status === "open" ? -1 : 1
		);
	}

	/** Monster notes (`type: monster`) belonging to `campaignPath` — the Home /
	 * World panel's monster group and the prep Monsters step (M18, 5e module).
	 * Sorted by CR ascending, then name. */
	monstersOf(campaignPath: string): MonsterNoteModel[] {
		const models: MonsterNoteModel[] = [];
		for (const note of this.index.values()) {
			if (note.type !== "monster") continue;
			const fm = readMonsterFm(note.fm);
			if (!fm) continue;
			if (this.campaignOf(fm.campaign, note.path) !== campaignPath) continue;
			models.push({ ...fm, path: note.path, name: note.file.basename });
		}
		return models.sort((a, b) => (a.cr === b.cr ? a.name.localeCompare(b.name) : a.cr - b.cr));
	}

	/** Every note of `campaignPath` that a text in one of its sessions may name. */
	notesOf(campaignPath: string): ReadonlyArray<{ name: string; path: string }> {
		return [
			...this.npcNotesOf(campaignPath),
			...this.locationNotesOf(campaignPath),
			...this.questsOf(campaignPath),
			...this.monstersOf(campaignPath),
			...this.pcsOf(campaignPath),
		];
	}

	/** The campaign's session-zero note (`type: session-zero`), if one exists —
	 * SCHEMA.md: one per campaign. Read by run mode's safety card (M6,
	 * `lines`/`veils` only) and the Home / Session zero panel (M9). */
	sessionZeroOf(campaignPath: string): SessionZeroModel | null {
		for (const note of this.index.values()) {
			if (note.type !== "session-zero") continue;
			const fm = readSessionZeroFm(note.fm);
			if (!fm) continue;
			if (this.campaignOf(fm.campaign, note.path) !== campaignPath) continue;
			return { ...fm, path: note.path };
		}
		return null;
	}

	/** Paths of the pack notes (`type: pack`) in the vault, by name. */
	packs(): string[] {
		return sortPacks([...this.index.values()].filter((note) => note.type === "pack").map((note) => note.path));
	}

	/** Path of the pack that `link`, an entry of the campaign note at
	 * `campaignPath`, names. Null if there is no such pack (any more). */
	linkedPack(link: string, campaignPath: string): string | null {
		return builtInId(link) === undefined ? packNamed(this.app, this.packs(), link, campaignPath) : this.builtIn.named(link);
	}

	/** Paths of the packs that a campaign uses: those it names, in its own order,
	 * then the built-in ones that come with what else it shows. */
	packsOf(campaign: PackUser): string[] {
		return this.withThoseOn((campaign.packs ?? []).flatMap((link) => this.linkedPack(link, campaign.path) ?? []), campaign);
	}

	/** `picked` (paths), and the built-in packs that are on by themselves. Not one
	 * that a copy among `picked` stands in for. */
	withThoseOn(picked: readonly string[], campaign: Pick<PackUser, "system" | "dnd5e">): string[] {
		const offered = picked.filter((path) => this.builtIn.isOffered(path));
		const copied = this.copiedIn(offered);
		const on = this.builtIn.onIn(campaign).filter((path) => !copied.includes(path));
		return [...new Set([...offered, ...on])];
	}

	/** Paths of the built-in packs that one of these packs (paths) is a copy of. */
	copiedIn(packs: readonly string[]): string[] {
		return this.packNotes(packs).flatMap(({ says }) => (says.copyOf === undefined ? [] : (this.builtIn.named(says.copyOf) ?? [])));
	}

	/** Whose monsters the encounters of the pack at `path` are made of, if it is a
	 * built-in one or a copy of one. */
	monstersIn(path: string): MonsterSource | undefined {
		return this.builtIn.at(this.copiedIn([path])[0] ?? path)?.monsters;
	}

	/** These packs (paths), or all in the vault, with what their notes say. */
	packNotes(paths: readonly string[] = this.packs()): PackNote[] {
		return paths.map((path) => ({ path, says: this.builtIn.at(path)?.says ?? readPackFm(this.index.get(path)?.fm) ?? {} }));
	}

	/** What the campaign's packs say about the steps: where several say something,
	 * the first of them counts. */
	packSays<K extends keyof PackFm>(campaign: PackUser, what: K): PackFm[K] {
		return firstSaid(this.packNotes(this.packsOf(campaign)), what);
	}

	/** Table and generator notes anywhere in the vault: which campaigns show
	 * them depends on the pack they are in (`tables/packs.ts`). For
	 * `tables/table-store.ts`, which reads what is in them. */
	rollNotes(): Pick<IndexedNote, "path" | "file" | "type" | "fm">[] {
		return [...this.index.values()].filter(({ type }) => type === "table" || type === "generator");
	}

	/** Reference cards (`type: card`) anywhere in the vault and in the built-in
	 * packs, each with the pack it is in. */
	cards(): CardNote[] {
		const packs = this.packs();
		const copies = this.packNotes(packs).flatMap(({ path, says }) => (says.copyOf === undefined ? [] : path));
		const inVault = [...this.index.values()].flatMap(({ type, path, fm }) => {
			const card = type === "card" ? readCardFm(fm) : null;
			if (!card) return [];
			const pack = packOf(packs, path);
			return [{ path, places: cardPlaces(card), pack, startsClosed: pack !== undefined && copies.includes(pack) }];
		});
		return [...inVault, ...this.builtIn.cards()];
	}

	/** The cards that a campaign shows in one place. */
	cardsOf(campaign: PackUser, place: CardPlace): ShownCard[] {
		return cardsIn(place, this.cards(), this.packsOf(campaign));
	}

	/** Path of the campaign that the note at `sourcePath` belongs to, going by
	 * its campaign `link`; by its place in the vault if the link leads to none. */
	campaignOf(link: string, sourcePath: string): string | null {
		return this.linkedCampaign(link, sourcePath) ?? campaignAround(this.pathsOfCampaigns(), sourcePath);
	}

	/** `campaignOf` by the link alone. */
	linkedCampaign(link: string, sourcePath: string): string | null {
		return campaignNamed(this.app, this.pathsOfCampaigns(), link, sourcePath);
	}

	private pathsOfCampaigns(): string[] {
		this.campaignPaths ??= [...this.index.values()].filter((note) => note.type === "campaign").map((note) => note.path);
		return this.campaignPaths;
	}
}

function fmEquals(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}
