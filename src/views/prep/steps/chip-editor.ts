import { AbstractInputSuggest, setIcon, type App, type TFile } from "obsidian";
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
	linksToOffer,
	removeLink,
	type LinkOffer,
} from "../../../sessions/link-list";
import type { StepContext } from "../step-context";
import type { LinkStepKey } from "../../../sessions/steps";
import type { SessionModel } from "../../../sessions/types";

/** A note that can be picked. */
export interface NoteChoice {
	name: string;
	path: string;
}

export interface ChipEditorOptions {
	/** Stable prefix for `data-key`s, e.g. "locations"/"npcs"/"monsters". */
	stepId: string;
	fmKey: LinkStepKey;
	placeholder: string;
	/** The notes the typeahead offers. Picking one adds a link to it. */
	suggestions: () => readonly NoteChoice[];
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
	/** Notes not to offer: an NPC who has died. */
	isOver?: (path: string) => boolean;
}

/**
 * `AbstractInputSuggest` subclass for the chip editor's typeahead. Never
 * overrides `selectSuggestion` (the base impl's `setValue()` + `onSelect`
 * dispatch is exactly what's needed) — see ui-recipes.md's leak rules.
 */
class VaultNoteSuggest extends AbstractInputSuggest<NoteChoice> {
	constructor(
		app: App,
		inputEl: HTMLInputElement,
		private readonly candidates: () => readonly NoteChoice[]
	) {
		super(app, inputEl);
	}

	protected getSuggestions(query: string): NoteChoice[] {
		const q = query.trim().toLowerCase();
		const all = this.candidates();
		const matches = q.length === 0 ? all : all.filter((c) => c.name.toLowerCase().includes(q));
		return matches.slice(0, 20);
	}

	renderSuggestion(choice: NoteChoice, el: HTMLElement): void {
		el.createDiv({ text: choice.name });
		if (notesCalled(this.candidates(), choice.name).length > 1) {
			el.createDiv({ cls: "strong-start-hint", text: choice.path.replace(/\.md$/, "") });
		}
	}
}

function notesCalled(notes: readonly NoteChoice[], name: string): NoteChoice[] {
	const key = name.trim().toLowerCase();
	return notes.filter((note) => note.name.toLowerCase() === key);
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

	const chipRow = container.createDiv({ cls: "strong-start-chip-row" });

	const inputRow = container.createDiv({ cls: "strong-start-chip-input-row" });
	const input = inputRow.createEl("input", {
		type: "text",
		cls: "strong-start-chip-input",
		attr: { placeholder: options.placeholder, "data-key": `${options.stepId}-add`, "data-draft": ctx.session.path },
	});

	const suggest = new VaultNoteSuggest(ctx.app, input, options.suggestions);
	// Rule: update state directly from `onSelect`, never rely on a
	// programmatic `inputEl.value` write round-tripping through a separate
	// change listener (ui-recipes.md).
	suggest.onSelect((choice) => {
		input.value = "";
		suggest.close();
		addNote(choice);
	});
	ctx.registerSuggest(suggest);

	ctx.registerDomEvent(input, "keydown", (evt) => {
		if (evt.isComposing) return; // Enter confirming an IME candidate must not commit
			if (evt.key !== "Enter") return;
		evt.preventDefault();
		commitAdd(input.value);
	});

	const offersEl = container.createDiv({ cls: "strong-start-chip-offers", attr: { "data-key": `${options.stepId}-offers` } });

	function commitAdd(value: string): void {
		const trimmed = value.trim();
		if (trimmed.length === 0) return;
		input.value = "";
		const [note, another] = notesCalled(options.suggestions(), trimmed);
		if (note && !another) addNote(note);
		else addEntry(trimmed);
	}

	function addEntry(entry: string): void {
		commit((current) => addLink(current, entry));
		redraw();
	}

	/** Its note, as a link. A plain entry of that name becomes the link. */
	function addNote(choice: NoteChoice): void {
		const file = findNote(ctx.app, choice.path);
		if (!file) {
			addEntry(choice.name);
			return;
		}
		const link = noteLink(ctx.app, file);
		const leadsThere = (other: string): boolean => resolveLink(ctx.app, other, ctx.session.path) === file;
		commit((current) => addNoteLink(current, file.basename, link, leadsThere));
		redraw();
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
		preserveFocus(container, () => {
			drawChips();
			drawOffers();
		});
	}

	/** What the previous session lists and this one doesn't. */
	function drawOffers(): void {
		offersEl.empty();
		const earlier = options.offerFrom;
		if (!earlier || ctx.session.status === "played") return;

		const notes = options.suggestions();
		const offers = linksToOffer(earlier[options.fmKey], links, (entry, list) => {
			if (isWikilink(entry)) return resolveLink(ctx.app, entry, list === "earlier" ? earlier.path : ctx.session.path)?.path ?? null;
			const [note, another] = notesCalled(notes, entry);
			return note && !another ? note.path : null;
		}).filter((offer) => offer.path === null || !options.isOver?.(offer.path));
		if (offers.length === 0) return;

		offersEl.createSpan({ cls: "strong-start-hint", text: `From session ${earlier.session}:` });
		for (const offer of offers) {
			const button = offersEl.createEl("button", {
				cls: "strong-start-chip-offer",
				attr: { type: "button", "aria-label": `Add ${offer.name}` },
			});
			setIcon(button.createSpan({ cls: "strong-start-thread-add-icon" }), "plus");
			button.createSpan({ text: offer.name });
			ctx.registerDomEvent(button, "click", () => takeOffer(offer));
		}
	}

	function takeOffer(offer: LinkOffer): void {
		if (offer.path === null) addEntry(offer.entry);
		else addNote({ name: offer.name, path: offer.path });
		announce(container, `${offer.name} added.`);
	}

	function drawChips(): void {
		chipRow.empty();
		if (links.length === 0) {
			chipRow.createSpan({ cls: "strong-start-empty-state", text: "None yet." });
			return;
		}

		const notes = options.createNote ? options.suggestions() : [];
		for (const raw of links) {
			const name = displayText(raw);
			const chip = chipRow.createDiv({
				cls: "strong-start-chip",
				attr: { "data-key": `${options.stepId}-chip-${raw}` },
			});

			if (isWikilink(raw)) {
				const label = chip.createEl("a", { cls: "strong-start-chip-label is-linked", text: name, attr: { href: "#" } });
				ctx.registerDomEvent(label, "click", (evt) => {
					evt.preventDefault();
					const dest = resolveLink(ctx.app, raw, ctx.session.path);
					if (dest) void ctx.openNote(dest.path);
				});

				const onEdit = options.onEdit;
				if (onEdit) {
					const dest = resolveLink(ctx.app, raw, ctx.session.path);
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
				const [note, another] = notesCalled(notes, raw);
				if (note && !another) {
					// It has a note already: a second one of that name would do harm.
					const linkBtn = chip.createEl("button", { text: "Link note", cls: "strong-start-chip-create" });
					ctx.registerDomEvent(linkBtn, "click", () => addNote(note));
				} else if (options.createNote) {
					const createBtn = chip.createEl("button", { text: "Create note", cls: "strong-start-chip-create" });
					ctx.registerDomEvent(createBtn, "click", () => void handleCreate(raw));
				}
			}

			const removeBtn = chip.createEl("button", {
				cls: "strong-start-icon-button",
				attr: { "aria-label": `Remove ${name}`, type: "button" },
			});
			setIcon(removeBtn, "x");
			ctx.registerDomEvent(removeBtn, "click", () => {
				commit((current) => removeLink(current, raw));
				redraw();
			});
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
