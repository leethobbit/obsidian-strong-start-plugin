// Pure — no `obsidian` import. Packs that are in the plugin's code
// (`src/content/packs/`) and not in the vault. Such a pack is a folder of notes
// that aren't there: they have paths, which no real note can have, and are read
// by the same functions as real ones. So it works like any other pack, and its
// copy in the vault (`copy-pack.ts`) is the same pack.

import type { CampaignModel } from "../campaigns/types";
import { cardPlaces, readCardFm, type CardPlace } from "../cards/card-schema";
import type { CardNote } from "../cards/cards";
import type { GeneratorFm } from "../generators/generator-schema";
import { ownGenerator } from "../generators/own";
import type { Generator } from "../generators/types";
import type { MonsterSource } from "../sessions/note-choice";
import type { PackFm } from "./pack-schema";
import { builtInEntry, builtInId } from "./packs";
import { readRollNote } from "./roll-note";
import type { TableFm } from "./table-schema";
import type { RollTable } from "./types";

export interface BuiltInPack {
	/** Kebab-case, forever: campaign notes name the pack by it. */
	id: string;
	/** Also the name of a copy's folder and note. */
	name: string;
	/** What is in it, and what was changed about the text, for the note of a copy. */
	about: string;
	licence: PackLicence;
	/** What a pack's note says about the steps. */
	says: Omit<PackFm, "copyOf">;
	/** It is on, without being picked, where this feature shows (`features.ts`). */
	feature?: "dnd5e";
	/** Which notes the monsters in its encounters lead to. */
	monsters?: MonsterSource;
	/** Whether a campaign's System field names its game. */
	isSystem?: (system: string) => boolean;
	notes: readonly BuiltInNote[];
}

export interface PackLicence {
	/** Word for word what the licence asks for. */
	notice: string;
	/** What was done to the text, if the licence wants that told. */
	changes?: string;
	/** What the link to it is called. */
	title: string;
	url: string;
}

export interface BuiltInNote {
	name: string;
	/** Its folder within the pack, if it isn't right in there. */
	folder?: string;
	/** What is under `lazyCampaign`, as in a note (SCHEMA.md). */
	fm: ({ type: "table" } & TableFm) | ({ type: "generator" } & GeneratorFm) | { type: "card"; showIn?: CardPlace[] };
	/** Without links to other notes: they would lead nowhere outside a copy. */
	body: string;
}

/** Wherever the plugin credits a pack. In a copy's note, `about` has to say what was changed. */
export function creditOf({ notice, changes }: PackLicence): string {
	return changes === undefined ? notice : `${notice} ${changes}`;
}

/** What says which features a campaign shows. */
type Shows = Pick<CampaignModel, "system" | "dnd5e">;

/** What is in the packs, as if it were read from notes. */
interface Contents {
	/** By the path of the pack's note. */
	packs: ReadonlyMap<string, BuiltInPack>;
	notes: ReadonlyMap<string, BuiltInNote>;
	tables: readonly RollTable[];
	generators: readonly Generator[];
	cards: readonly CardNote[];
}

export class BuiltInPacks {
	private contents: Contents | null = null;

	constructor(
		private readonly packs: readonly BuiltInPack[] = [],
		/** `featureShown` with the settings of now. */
		private readonly shows: (feature: string, campaign: Shows | null) => boolean = () => true
	) {}

	all(): readonly BuiltInPack[] {
		return this.packs;
	}

	/** Paths of those a GM can pick: not one for a feature that is off in the
	 * settings. */
	paths(): string[] {
		return [...this.read().packs.keys()].filter((path) => this.isOffered(path));
	}

	/** False for one whose feature is off in the settings, true for a pack in the
	 * vault. */
	isOffered(path: string): boolean {
		const feature = this.at(path)?.feature;
		return feature === undefined || this.shows(feature, null);
	}

	/** Paths of those that are on in a campaign without being picked. */
	onIn(campaign: Shows | null): string[] {
		return [...this.read().packs].filter(([, { feature }]) => feature !== undefined && this.shows(feature, campaign)).map(([path]) => path);
	}

	/** Paths of those whose game the System field names. */
	forSystem(system: string): string[] {
		return this.paths().filter((path) => this.at(path)?.isSystem?.(system) === true);
	}

	/** By the path of its note. */
	at(path: string): BuiltInPack | undefined {
		return this.read().packs.get(path);
	}

	/** Path of the one that an entry in a campaign's `packs` names. Null if this
	 * version of the plugin has no such pack. */
	named(entry: string): string | null {
		const id = builtInId(entry);
		return [...this.read().packs].find(([, pack]) => pack.id === id)?.[0] ?? null;
	}

	/** Always the same object for the same path. */
	noteAt(path: string): BuiltInNote | undefined {
		return this.read().notes.get(path);
	}

	/** Of all packs, as `TableStore` and `CampaignStore` have those of the vault. */
	tables(): readonly RollTable[] {
		return this.read().tables;
	}

	generators(): readonly Generator[] {
		return this.read().generators;
	}

	cards(): readonly CardNote[] {
		return this.read().cards;
	}

	/** Once, when it is first asked for: when the layout is ready, not before. */
	private read(): Contents {
		this.contents ??= contentsOf(this.packs);
		return this.contents;
	}
}

/** Where a pack's note would be, and the others beside it: "built-in:draw-steel/…". */
function folderOf({ id }: BuiltInPack): string {
	return builtInEntry(id);
}

function contentsOf(all: readonly BuiltInPack[]): Contents {
	const packs = new Map(all.map((pack) => [`${folderOf(pack)}/${pack.name}.md`, pack]));
	const notes = new Map<string, BuiltInNote>();
	const tables: RollTable[] = [];
	const generators: Generator[] = [];
	const cards: CardNote[] = [];
	for (const [packPath, pack] of packs) {
		for (const note of pack.notes) {
			const path = `${folderOf(pack)}/${pathInPack(note)}`;
			notes.set(path, note);
			const card = note.fm.type === "card" ? readCardFm(note.fm) : null;
			if (card) {
				cards.push({ path, places: cardPlaces(card), pack: packPath, startsClosed: true });
				continue;
			}
			const { table, generator } = readRollNote({ path, name: note.name, pack: packPath }, { ...note.fm }, note.body);
			if (generator) generators.push(ownGenerator(table, generator));
			else tables.push(table);
		}
	}
	return { packs, notes, tables, generators, cards };
}

/** "Encounters/Level 1.md" */
export function pathInPack({ folder, name }: Pick<BuiltInNote, "folder" | "name">): string {
	return folder === undefined ? `${name}.md` : `${folder}/${name}.md`;
}
