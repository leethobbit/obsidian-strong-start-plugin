import { AbstractInputSuggest, Notice, setIcon, type App, type TFile } from "obsidian";
import { announce } from "../../../lib/announce";
import { findNote } from "../../../lib/find-note";
import { noteLink, resolveLink } from "../../../lib/note-link";
import { preserveFocus } from "../../../lib/focus-preserve";
import { isNameIn, linkEncounter, type Encounter } from "../../../sessions/encounter-links";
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
	tokenizeWikilinks,
	type EntryDest,
	type LinkOffer,
} from "../../../sessions/link-list";
import {
	isCalled,
	isUnclear,
	noteCalled,
	notesCalled,
	rankChoices,
	tellApart,
	type NoteChoice,
	type Notes,
} from "../../../sessions/note-choice";
import { renderAddButton } from "../../panel-kit";
import type { StepContext } from "../step-context";
import type { LinkStepKey } from "../../../sessions/steps";
import type { SessionModel } from "../../../sessions/types";

/** The offers close up when one is taken, so the second half of a double-click
 * is on the next one. Short: pressing on in the same place takes them all. */
const DOUBLE_CLICK_MS = 300;

/** The last one put into each field, by the step and the session. Not in the editor:
 * a redraw makes a new one, and puts the text back into its field. The GM can have
 * replaced the text since. */
const encounters = new Map<string, Encounter>();

interface NoteSources {
	/** The notes the typeahead offers. Picking one adds a link to it. */
	suggestions: () => readonly NoteChoice[];
	/** This campaign's own among them, if they aren't all: a name means one of
	 * these first. */
	ownNotes?: () => readonly NoteChoice[];
}

/** Both lists, looked up once for each press or redraw: every look goes through
 * all of the plugin's notes. */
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
	private notes: Notes = { all: [], own: [] };

	constructor(
		app: App,
		inputEl: HTMLInputElement,
		private readonly sources: NoteSources,
		private readonly isSettled: (text: string, notes: Notes) => boolean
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

	protected getSuggestions(query: string): NoteChoice[] {
		this.notes = lookUp(this.sources);
		if (query.trim().length === 0) return this.quiet ? [] : this.notes.all.slice(0, 20);
		this.quiet = false;
		if (this.isSettled(query, this.notes)) return [];
		return rankChoices(this.notes, query).slice(0, 20);
	}

	renderSuggestion(choice: NoteChoice, el: HTMLElement): void {
		el.createDiv({ text: choice.name });
		const { name, path, level } = choice;
		const hint = path === "" ? "Only the name, without a link" : (tellApart(this.notes.all, name, path) ?? level);
		if (hint) el.createDiv({ cls: "strong-start-hint strong-start-suggest-hint", text: hint });
	}
}

/** What the notes are called here: not always what the file is. */
function nameOf(file: TFile, { all }: Notes): string {
	return all.find(({ path }) => path === file.path)?.name ?? file.basename;
}

export interface ChipEditorHandle {
	/** Populate the pending "add" input without committing it — used by the
	 * NPCs step's "Roll a name" inspire control, which fills the input for the
	 * GM to accept/edit rather than creating a chip outright (docs/plan.md:
	 * "insert puts the name into the chip-editor input; does not create a
	 * note"). */
	setInputValue(value: string): void;
	/** The same for a rolled encounter. Its monsters become links when it is added. */
	insertEncounter(encounter: Encounter): void;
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
	const field = `${options.stepId}\n${ctx.session.path}`;

	const chipRow = container.createDiv({ cls: "strong-start-chip-row" });

	const inputRow = container.createDiv({ cls: "strong-start-add-row" });
	const input = inputRow.createEl("input", {
		type: "text",
		cls: "strong-start-chip-input",
		attr: { placeholder: options.placeholder, "data-key": `${options.stepId}-add`, "data-draft": ctx.session.path },
	});

	const suggest = new VaultNoteSuggest(ctx.app, input, options, isSettled);
	// Rule: update state directly from `onSelect`, never rely on a
	// programmatic `inputEl.value` write round-tripping through a separate
	// change listener (ui-recipes.md).
	suggest.onSelect((choice) => {
		clearInput();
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

	function clearInput(): void {
		input.value = "";
		encounters.delete(field);
	}

	function commitAdd(value: string): void {
		const trimmed = value.trim();
		if (trimmed.length === 0) return;
		const encounter = encounters.get(field);
		clearInput();
		const notes = lookUp(options);
		const note = encounter && isNameIn(encounter, trimmed, notes) ? null : noteCalled(notes, trimmed);
		if (note) addNote(note, notes);
		else if (encounter) addEncounter(trimmed, encounter, notes);
		else addEntry(trimmed);
	}

	/** A rolled text that is still as it was. Nothing is offered for it: Enter would
	 * add "Hunting a ghost" instead of "A ghost". Unless it is one name and the GM has
	 * to say which note is meant. */
	function isSettled(text: string, notes: Notes): boolean {
		const encounter = encounters.get(field);
		if (encounter?.text !== text) return false;
		return !isUnclear(notes, text) || linkEncounter(text, encounter, notes, () => "") !== text;
	}

	/** The words stay as they are. */
	function addEncounter(text: string, encounter: Encounter, notes: Notes): void {
		const entry = linkEncounter(text, encounter, notes, ({ path }, name) => {
			const file = findNote(ctx.app, path);
			const link = file && linkTo(file, notes, name);
			return link && displayText(link) === name ? link : null;
		});
		const file = entry !== text && isWikilink(entry) ? noteOf(entry, notes) : null;
		if (file) addLinkTo(file, entry, notes, displayText(entry));
		else addEntry(entry);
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
		else addEntry(file ? nameOf(file, notes) : choice.name);
	}

	/** `shownAs`: what the GM would look for in the list. */
	function addLinkTo(file: TFile, link: string, notes: Notes, shownAs = nameOf(file, notes)): void {
		const name = nameOf(file, notes);
		const choice = notes.all.find(({ path }) => path === file.path);
		const asTyped = choice && links.find((entry) => !isWikilink(entry) && isCalled(choice, entry));
		const leadsThere = (entry: string): boolean => isLinkTo(file, entry, notes);
		const listed = links.find((entry) => isWikilink(entry) && leadsThere(entry));
		commit((current) => addNoteLink(current, asTyped ?? name, link, leadsThere));
		redraw();
		if (listed !== undefined && displayText(listed) !== shownAs) {
			new Notice(`${shownAs} is on the list already, as “${displayText(listed)}”.`);
		}
	}

	/** Null if no link leads there: a note's name can have brackets in it. */
	function linkTo(file: TFile, notes: Notes, shownAs = nameOf(file, notes)): string | null {
		const link = noteLink(ctx.app, file, "", shownAs);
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
			const place = offer.dest && tellApart(notes.all, offer.name, offer.dest.path);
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
		else if (isWikilink(entry) && name !== nameOf(file, notes) && noteOf(entry, notes) === file) addLinkTo(file, entry, notes);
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
				drawLink(chip, name, raw);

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
				const label = chip.createSpan({ cls: "strong-start-chip-label" });
				for (const { display, target } of tokenizeWikilinks(raw)) {
					if (target !== undefined && noteOf(target, notes)) drawLink(label, display, target);
					else label.appendText(display);
				}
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

	function drawLink(parent: HTMLElement, text: string, link: string): void {
		const label = parent.createEl("a", { cls: "strong-start-chip-label is-linked", text, attr: { href: "#" } });
		ctx.registerDomEvent(label, "click", (evt) => {
			evt.preventDefault();
			const dest = noteOf(link, lookUp(options));
			if (dest) void ctx.openNote(dest.path);
		});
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

	function setInputValue(value: string): void {
		input.value = value;
		input.focus();
	}

	redraw();

	return {
		setInputValue,
		insertEncounter(encounter: Encounter) {
			encounters.set(field, encounter);
			setInputValue(encounter.text);
		},
	};
}
