import { AbstractInputSuggest, Notice, setIcon, type App, type TFile } from "obsidian";
import { announce } from "../../../lib/announce";
import { findNote } from "../../../lib/find-note";
import { noteLink, resolveLink } from "../../../lib/note-link";
import { preserveFocus } from "../../../lib/focus-preserve";
import {
	addLink,
	addNoteLink,
	convertToWikilink,
	displayText,
	isWikilink,
	linkPart,
	linksToOffer,
	removeLink,
	shownText,
	type EntryDest,
	type LinkOffer,
} from "../../../sessions/link-list";
import { renderAddButton } from "../../panel-kit";
import type { StepContext } from "../step-context";
import type { LinkStepKey } from "../../../sessions/steps";
import type { SessionModel } from "../../../sessions/types";

/** A note that can be picked. */
export interface NoteChoice {
	name: string;
	path: string;
}

/** The offers close up when one is taken, so the second half of a double-click
 * is on the next one. Short: pressing on in the same place takes them all. */
const DOUBLE_CLICK_MS = 300;

interface NoteSources {
	/** The notes the typeahead offers. Picking one adds a link to it. */
	suggestions: () => readonly NoteChoice[];
	/** This campaign's own among them, if they aren't all: a name means one of
	 * these first. */
	ownNotes?: () => readonly NoteChoice[];
}

/** Both lists, looked up once for each press or redraw: every look goes through
 * all of the plugin's notes. */
interface Notes {
	all: readonly NoteChoice[];
	own: readonly NoteChoice[];
}

function lookUp({ suggestions, ownNotes }: NoteSources): Notes {
	const all = suggestions();
	return { all, own: ownNotes?.() ?? all };
}

export interface ChipEditorOptions extends NoteSources {
	/** Stable prefix for `data-key`s, e.g. "locations"/"npcs"/"monsters". */
	stepId: string;
	fmKey: LinkStepKey;
	placeholder: string;
	/** What the button beside the field does, for a screen reader. */
	addLabel: string;
	/** Omitted for monsters — no create-note affordance (SCHEMA.md: no
	 * monster note type in v1, monsters are strings or links to the GM's own
	 * notes). */
	createNote?: (name: string) => Promise<{ file: TFile } | null>;
	/** M17: when set, resolved wikilink chips get a pencil opening the entity
	 * editor for the linked note. The label click stays "open note" — muscle
	 * memory. Omitted for monsters (no note type to edit). */
	onEdit?: (resolvedPath: string) => void;
	/** What this session lists is offered here, one press to add. */
	offerFrom?: SessionModel | null;
	/** Notes not to offer: the NPCs who have died. */
	notesOver?: () => readonly NoteChoice[];
}

/**
 * `AbstractInputSuggest` subclass for the chip editor's typeahead. Never
 * overrides `selectSuggestion` (the base impl's `setValue()` + `onSelect`
 * dispatch is exactly what's needed) — see ui-recipes.md's leak rules.
 */
class VaultNoteSuggest extends AbstractInputSuggest<NoteChoice> {
	private quiet = false;

	constructor(
		app: App,
		inputEl: HTMLInputElement,
		private readonly sources: NoteSources
	) {
		super(app, inputEl);
	}

	/** Something was added, and the field has the focus again. The list would
	 * cover it, and take the next Enter. A phone opens it only when the keyboard
	 * is up, so closing it now isn't enough. */
	rest(): void {
		this.quiet = true;
		this.close();
	}

	/** The field was left: coming back to it opens the list. */
	wake(): void {
		this.quiet = false;
	}

	/** Enter takes the first, so that has to be the note called what was typed. */
	protected getSuggestions(query: string): NoteChoice[] {
		const q = query.trim().toLowerCase();
		const notes = lookUp(this.sources);
		if (q.length === 0) return this.quiet ? [] : notes.all.slice(0, 20);
		this.quiet = false;
		const meant = noteCalled(notes, q)?.path;
		const ranked: NoteChoice[][] = [[], [], [], []];
		for (const choice of notes.all) {
			const name = choice.name.toLowerCase();
			if (name === q) ranked[choice.path === meant ? 0 : 1].push(choice);
			else if (name.startsWith(q)) ranked[2].push(choice);
			else if (name.includes(q)) ranked[3].push(choice);
		}
		return ranked.flat().slice(0, 20);
	}

	renderSuggestion(choice: NoteChoice, el: HTMLElement): void {
		el.createDiv({ text: choice.name });
		const place = placeOf(this.sources.suggestions(), choice);
		if (place) el.createDiv({ cls: "strong-start-hint", text: place });
	}
}

function notesCalled(notes: readonly NoteChoice[], name: string): NoteChoice[] {
	const key = name.trim().toLowerCase();
	return notes.filter((note) => note.name.toLowerCase() === key);
}

/** The note that a name alone means, null if that could be more than one. */
function noteCalled({ own, all }: Notes, name: string): NoteChoice | null {
	for (const notes of [own, all]) {
		const [note, another] = notesCalled(notes, name);
		if (note) return another ? null : note;
	}
	return null;
}

/** Where a note is, if its name doesn't tell it from another. */
function placeOf(all: readonly NoteChoice[], { name, path }: NoteChoice): string | null {
	return notesCalled(all, name).length > 1 ? path.replace(/\.md$/, "") : null;
}

export interface ChipEditorHandle {
	/** Populate the pending "add" input without committing it — used by the
	 * NPCs step's "Roll a name" inspire control, which fills the input for the
	 * GM to accept/edit rather than creating a chip outright (docs/plan.md:
	 * "insert puts the name into the chip-editor input; does not create a
	 * note"). */
	setInputValue(value: string): void;
}

/**
 * Shared link-chip editor over a session frontmatter string array — used by
 * the Locations, NPCs, and Monsters steps. Keeps its own local `links` array
 * (mirrors `list-section-editor.ts`'s `rows` pattern) so it never has to read
 * back through the (snapshot) `ctx.session` after its own edit.
 */
export function renderChipEditor(container: HTMLElement, ctx: StepContext, options: ChipEditorOptions): ChipEditorHandle {
	let links = [...ctx.session[options.fmKey]];
	let offerTakenAt = 0;

	const chipRow = container.createDiv({ cls: "strong-start-chip-row" });

	const inputRow = container.createDiv({ cls: "strong-start-add-row" });
	const input = inputRow.createEl("input", {
		type: "text",
		cls: "strong-start-chip-input",
		attr: { placeholder: options.placeholder, "data-key": `${options.stepId}-add`, "data-draft": ctx.session.path },
	});

	const suggest = new VaultNoteSuggest(ctx.app, input, options);
	// Rule: update state directly from `onSelect`, never rely on a
	// programmatic `inputEl.value` write round-tripping through a separate
	// change listener (ui-recipes.md).
	suggest.onSelect((choice) => {
		input.value = "";
		suggest.close();
		addNote(choice, lookUp(options));
	});
	ctx.registerSuggest(suggest);
	ctx.registerDomEvent(input, "blur", () => suggest.wake());

	ctx.registerDomEvent(input, "keydown", (evt) => {
		if (evt.isComposing) return; // Enter confirming an IME candidate must not commit
			if (evt.key !== "Enter") return;
		evt.preventDefault();
		commitAdd(input.value);
	});

	renderAddButton(inputRow, {
		text: "Add",
		label: options.addLabel,
		key: `${options.stepId}-add-button`,
		registerDomEvent: ctx.registerDomEvent,
		onClick: () => {
			commitAdd(input.value);
			input.focus();
			suggest.rest();
		},
	});

	const offersEl = container.createDiv({ cls: "strong-start-chip-offers", attr: { "data-key": `${options.stepId}-offers` } });

	function commitAdd(value: string): void {
		const trimmed = value.trim();
		if (trimmed.length === 0) return;
		input.value = "";
		const notes = lookUp(options);
		const note = noteCalled(notes, trimmed);
		if (note) addNote(note, notes);
		else addEntry(trimmed);
	}

	function addEntry(entry: string): void {
		commit((current) => addLink(current, entry));
		redraw();
	}

	/** Its note, as a link. A plain entry of that name becomes the link. */
	function addNote(choice: NoteChoice, notes: Notes): void {
		const file = findNote(ctx.app, choice.path);
		const link = file && linkTo(file, notes);
		if (file && link) addLinkTo(file, link, notes);
		else addEntry(file?.basename ?? choice.name);
	}

	function addLinkTo(file: TFile, link: string, notes: Notes): void {
		const leadsThere = (entry: string): boolean => isLinkTo(file, entry, notes);
		const listed = links.find((entry) => isWikilink(entry) && leadsThere(entry));
		commit((current) => addNoteLink(current, file.basename, link, leadsThere));
		redraw();
		if (listed !== undefined && displayText(listed) !== file.basename) {
			new Notice(`${file.basename} is on the list already, as “${displayText(listed)}”.`);
		}
	}

	/** Null if no link leads there: a note's name can have brackets in it. */
	function linkTo(file: TFile, notes: Notes): string | null {
		const link = noteLink(ctx.app, file);
		return isWikilink(link) && noteOf(link, notes) === file ? link : null;
	}

	/** The note that an entry leads to, in this session or in the one at `sourcePath`. */
	function noteOf(link: string, notes: Notes, sourcePath = ctx.session.path): TFile | null {
		return resolveLink(ctx.app, link, sourcePath, notes.own);
	}

	/** To the note itself, not to a part of it. */
	function isLinkTo(file: TFile, entry: string, notes: Notes): boolean {
		return noteOf(entry, notes) === file && linkPart(entry, file.basename) === "";
	}

	/** Every edit is saved as a change to the note's current list, never as
	 * this editor's copy of it — the copy can be older than the note (a chip
	 * added from the generators, a rebuild racing "Create note"). */
	function commit(change: (current: readonly string[]) => string[]): void {
		links = change(links);
		void ctx
			.patchFrontmatter((fm) => ({ ...fm, [options.fmKey]: change(fm[options.fmKey]) }))
			.then(() => ctx.requestSoftRefresh());
	}

	function redraw(): void {
		const notes = lookUp(options);
		preserveFocus(container, () => {
			drawChips(notes);
			drawOffers(notes);
		});
	}

	/** What the previous session lists and this one doesn't. */
	function drawOffers(notes: Notes): void {
		offersEl.empty();
		const earlier = options.offerFrom;
		if (!earlier || ctx.session.status === "played") return;

		const destOf = (entry: string, list: "earlier" | "current"): EntryDest | null => {
			if (isWikilink(entry)) {
				const file = noteOf(entry, notes, list === "earlier" ? earlier.path : ctx.session.path);
				return file && { path: file.path, part: linkPart(entry, file.basename) };
			}
			const note = noteCalled(notes, entry);
			return note && { path: note.path, part: "" };
		};
		const over = new Set(options.notesOver?.().map(({ path }) => path));
		const offers = linksToOffer(earlier[options.fmKey], links, destOf).filter(({ dest }) => !dest || !over.has(dest.path));
		if (offers.length === 0) return;

		offersEl.createSpan({ cls: "strong-start-hint", text: `From session ${earlier.session}:` });
		for (const offer of offers) {
			const place = offer.dest && placeOf(notes.all, { name: offer.name, path: offer.dest.path });
			const name = shownText(offer.name);
			const button = offersEl.createEl("button", {
				cls: "strong-start-chip-offer",
				attr: { type: "button", "aria-label": `Add ${name}${place ? `, ${place}` : ""}` },
			});
			setIcon(button.createSpan({ cls: "strong-start-thread-add-icon" }), "plus");
			button.createSpan({ text: name });
			if (place) button.createSpan({ cls: "strong-start-hint", text: place });
			ctx.registerDomEvent(button, "click", (evt) => {
				// No `detail`: it was the keyboard.
				if (evt.detail > 0 && Date.now() - offerTakenAt < DOUBLE_CLICK_MS) return;
				offerTakenAt = Date.now();
				takeOffer(offer);
			});
		}
	}

	function takeOffer({ entry, name, dest }: LinkOffer): void {
		const file = dest && findNote(ctx.app, dest.path);
		const notes = lookUp(options);
		if (!file) addEntry(dest ? name : entry);
		else if (dest.part !== "") addEntry(entry);
		// Called something else there: that goes for this session too.
		else if (isWikilink(entry) && name !== file.basename && noteOf(entry, notes) === file) addLinkTo(file, entry, notes);
		else addNote({ name, path: file.path }, notes);
		announce(container, `${shownText(name)} added.`);
	}

	function drawChips(notes: Notes): void {
		chipRow.empty();
		if (links.length === 0) {
			chipRow.createSpan({ cls: "strong-start-empty-state", text: "None yet." });
			return;
		}

		for (const raw of links) {
			const name = isWikilink(raw) ? displayText(raw) : shownText(raw); // "3 [[Ghouls]]"
			const chip = chipRow.createDiv({
				cls: "strong-start-chip",
				attr: { "data-key": `${options.stepId}-chip-${raw}` },
			});

			if (isWikilink(raw)) {
				const label = chip.createEl("a", { cls: "strong-start-chip-label is-linked", text: name, attr: { href: "#" } });
				ctx.registerDomEvent(label, "click", (evt) => {
					evt.preventDefault();
					const dest = noteOf(raw, lookUp(options));
					if (dest) void ctx.openNote(dest.path);
				});

				const onEdit = options.onEdit;
				if (onEdit) {
					const dest = noteOf(raw, notes);
					if (dest) {
						const editBtn = chip.createEl("button", {
							cls: "strong-start-icon-button strong-start-chip-edit",
							attr: { "aria-label": `Edit ${name}`, type: "button" },
						});
						setIcon(editBtn, "pencil");
						ctx.registerDomEvent(editBtn, "click", () => onEdit(dest.path));
					}
				}
			} else {
				chip.createSpan({ cls: "strong-start-chip-label", text: name });
				if (options.createNote) renderNoteButton(chip, raw, notes);
			}

			const removeBtn = chip.createEl("button", {
				cls: "strong-start-icon-button",
				attr: { "aria-label": `Remove ${name}`, type: "button" },
			});
			setIcon(removeBtn, "x");
			ctx.registerDomEvent(removeBtn, "click", () => {
				const latest = lookUp(options);
				const note = isWikilink(raw) ? null : noteCalled(latest, raw);
				const file = note && findNote(ctx.app, note.path);
				commit(removeLink(links, raw, (entry) => file !== null && isLinkTo(file, entry, latest)));
				redraw();
			});
		}
	}

	/** For an entry that is only a name. */
	function renderNoteButton(chip: HTMLElement, name: string, notes: Notes): void {
		const note = noteCalled(notes, name);
		const file = note && findNote(ctx.app, note.path);
		if (note && file && linkTo(file, notes)) {
			const linkBtn = chip.createEl("button", { text: "Link note", cls: "strong-start-chip-create" });
			ctx.registerDomEvent(linkBtn, "click", () => addNote(note, lookUp(options)));
		} else if (notesCalled(notes.all, name).length === 0) {
			// Not if there is one it can't be linked to: a second would do harm.
			const createBtn = chip.createEl("button", { text: "Create note", cls: "strong-start-chip-create" });
			ctx.registerDomEvent(createBtn, "click", () => void handleCreate(name));
		}
	}

	async function handleCreate(plainValue: string): Promise<void> {
		if (!options.createNote) return;
		const created = await options.createNote(plainValue);
		if (!created) return;
		const link = noteLink(ctx.app, created.file);
		commit((current) => convertToWikilink(current, plainValue, link));
		// Creating the note may have rebuilt the board while we waited, leaving
		// this editor's own DOM detached.
		ctx.requestRerender();
	}

	redraw();

	return {
		setInputValue(value: string) {
			input.value = value;
			input.focus();
		},
	};
}
