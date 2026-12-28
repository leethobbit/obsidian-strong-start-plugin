// Obsidian glue — how a panel saves the prose typed into one of a note's
// managed sections. An editor holds a whole section, so saving it as it stands
// would undo any edit from elsewhere since the editor was drawn. This keeps
// track of what each one was drawn from and merges (`mergeLines`) when the note
// has moved on.
//
// Text whose save failed exists nowhere but in its editor: it is kept here, put
// back by `draw`, and saved again by `retry` and after the next save that works.

import { Notice, type App, type TFile } from "obsidian";
import { findNote, isSameNote, noteRenamed } from "./find-note";
import { mergeLines } from "./merge-lines";
import { updateNoteSection } from "./note-sections";
import { tryFileOp } from "./notify";
import type { PendingWrites } from "./pending-writes";
import { parseSections, replaceSection, sectionContent, withSection } from "./sections";

interface TypedSection {
	path: string;
	heading: string;
	text: string;
	/** Finds or creates the note, if there was none when the editor was drawn. */
	prepare?: () => Promise<TFile>;
	failed: boolean;
}

interface DrawnNote {
	path: string;
	/** The note's text when the panel was last drawn from it. */
	body: string;
	/** Sections saved since, by lower-case heading: what the panel shows. */
	since: Map<string, string>;
}

export class SectionSaver {
	/** The newest text of every section that isn't safely in its note. */
	private readonly unsaved = new Set<TypedSection>();
	private drawn: DrawnNote[] = [];
	/** One save at a time, so each knows what the one before it left. */
	private queue: Promise<unknown> = Promise.resolve();

	constructor(
		private readonly app: App,
		private readonly pending: PendingWrites
	) {}

	/** Call with the note as just read, right before drawing its editors.
	 * Returns what to draw them from: `body`, with any text that isn't in the
	 * note yet put back. */
	draw(path: string, body: string): string {
		const unsaved = this.in(path);
		// A box that keeps its unsaved text still goes back to the older note.
		// That includes text on its way: its save may only now find out what
		// else has changed.
		const since = new Map<string, string>();
		for (const { heading } of unsaved) {
			const shown = this.shown(path, heading);
			if (shown !== null) since.set(heading.toLowerCase(), shown);
		}
		this.drawn = this.drawn.filter((note) => !isSameNote(this.app, note.path, path));
		this.drawn.push({ path, body, since });
		return unsaved.reduce((text, section) => withSection(text, section.heading, section.text), body);
	}

	/** The panel changed this section some other way (a ticked scene, a log
	 * line) and shows it as it is in `body`. */
	redrawn(path: string, heading: string, body: string): void {
		this.noteAt(path)?.since.set(heading.toLowerCase(), sectionContent(body, heading));
	}

	/** False if the note says something the panel doesn't show. A panel skips
	 * the redraw for its own saves, which it can only tell by their timing, so
	 * an edit from elsewhere right after one would go unnoticed. `alsoShown`
	 * checks what else the panel shows of the note. False as well if the note
	 * can't be read: the redraw tells the GM, and tries again. */
	async isCurrent(path: string, alsoShown: (body: string) => boolean = () => true): Promise<boolean> {
		const file = findNote(this.app, path);
		if (!file) return true;
		const body = await this.pending.readBetweenSaves(() => this.app.vault.cachedRead(file)).catch(() => null);
		if (body === null) return false;
		const note = this.noteAt(path);
		if (!note) return true;
		const headings = new Set([body, note.body].flatMap((text) => parseSections(text).map((section) => section.heading)));
		return [...headings].every((heading) => this.shown(path, heading) === sectionContent(body, heading)) && alsoShown(body);
	}

	/** Resolves to the note as it now stands, or null when the save failed (the
	 * Notice has been shown). */
	async save(path: string, heading: string, text: string, prepare?: () => Promise<TFile>): Promise<string | null> {
		const saved = await this.write({ path, heading, text, prepare, failed: false });
		if (saved !== null) this.retry(path);
		return saved;
	}

	/** Save again whatever couldn't be before, in `path` or in any note. */
	retry(path?: string): void {
		for (const section of path === undefined ? [...this.unsaved] : this.in(path)) {
			if (!section.failed) continue;
			// Its note is gone for good, so there is nowhere to save it.
			if (!section.prepare && !findNote(this.app, section.path)) this.unsaved.delete(section);
			else void this.write({ ...section, failed: false });
		}
	}

	private write(section: TypedSection): Promise<string | null> {
		// Newer text for a section takes the place of what was typed before.
		for (const older of this.in(section.path)) if (older.heading === section.heading) this.unsaved.delete(older);
		this.unsaved.add(section);
		const saved = this.queue.then(() => this.store(section));
		this.queue = saved;
		return this.pending.track(saved);
	}

	private async store(section: TypedSection): Promise<string | null> {
		const { path, heading, text } = section;
		let merged = false;
		let conflict = false;
		const saved = await tryFileOp(async () => {
			const note = await section.prepare?.();
			// Another device can have made the note, and somewhere else than
			// this one would have: from here on `path` stands for that note.
			if (note && !findNote(this.app, path)) noteRenamed(path, note.path);
			return updateNoteSection(this.app, path, heading, (current) => {
				const shown = this.shown(path, heading);
				merged = shown !== null && shown !== current;
				if (!merged) return text;
				const result = mergeLines(shown ?? "", asStored(heading, text), current);
				conflict = result.conflict;
				return result.text;
			});
		}, "Couldn't save that section — check the console for details.");
		if (saved === null) {
			section.failed = true;
			return null;
		}
		this.unsaved.delete(section);
		// After a merge the box still shows only what was typed in it.
		this.noteAt(path)?.since.set(heading.toLowerCase(), merged ? asStored(heading, text) : sectionContent(saved, heading));
		if (conflict) new Notice(`"${heading}" was also changed outside this tab, so both versions were kept.`);
		return saved;
	}

	/** What the panel shows of a section, as text saved in the note reads back.
	 * Null if it never drew the note. */
	private shown(path: string, heading: string): string | null {
		const note = this.noteAt(path);
		return note ? (note.since.get(heading.toLowerCase()) ?? sectionContent(note.body, heading)) : null;
	}

	private noteAt(path: string): DrawnNote | undefined {
		return this.drawn.find((note) => isSameNote(this.app, note.path, path));
	}

	private in(path: string): TypedSection[] {
		return [...this.unsaved].filter((section) => isSameNote(this.app, section.path, path));
	}
}

/** Typed text as it reads back once it is in a note (`replaceSection` demotes
 * headings and closes code fences). */
function asStored(heading: string, text: string): string {
	return sectionContent(replaceSection("", heading, text), heading);
}
