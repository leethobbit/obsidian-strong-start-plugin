import { AbstractInputSuggest, setIcon, type App, type TFile } from "obsidian";
import { noteLink, resolveLink } from "../../../lib/note-link";
import { preserveFocus } from "../../../lib/focus-preserve";
import { addLink, convertToWikilink, displayText, isWikilink, removeLink } from "../../../sessions/link-list";
import type { StepContext } from "../step-context";
import type { LinkStepKey } from "../../../sessions/steps";

export interface ChipEditorOptions {
	/** Stable prefix for `data-key`s, e.g. "locations"/"npcs"/"monsters". */
	stepId: string;
	fmKey: LinkStepKey;
	placeholder: string;
	/** Candidate display names for the typeahead. */
	suggestions: () => string[];
	/** Omitted for monsters — no create-note affordance (SCHEMA.md: no
	 * monster note type in v1, monsters are strings or links to the GM's own
	 * notes). */
	createNote?: (name: string) => Promise<{ file: TFile } | null>;
	/** M17: when set, resolved wikilink chips get a pencil opening the entity
	 * editor for the linked note. The label click stays "open note" — muscle
	 * memory. Omitted for monsters (no note type to edit). */
	onEdit?: (resolvedPath: string) => void;
}

/**
 * `AbstractInputSuggest` subclass for the chip editor's typeahead. Never
 * overrides `selectSuggestion` (the base impl's `setValue()` + `onSelect`
 * dispatch is exactly what's needed) — see ui-recipes.md's leak rules.
 */
class VaultNoteSuggest extends AbstractInputSuggest<string> {
	constructor(
		app: App,
		inputEl: HTMLInputElement,
		private readonly candidates: () => string[]
	) {
		super(app, inputEl);
	}

	protected getSuggestions(query: string): string[] {
		const q = query.trim().toLowerCase();
		const all = this.candidates();
		const matches = q.length === 0 ? all : all.filter((c) => c.toLowerCase().includes(q));
		return matches.slice(0, 20);
	}

	renderSuggestion(value: string, el: HTMLElement): void {
		el.setText(value);
	}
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
	suggest.onSelect((value) => commitAdd(value));
	ctx.registerSuggest(suggest);

	ctx.registerDomEvent(input, "keydown", (evt) => {
		if (evt.isComposing) return; // Enter confirming an IME candidate must not commit
			if (evt.key !== "Enter") return;
		evt.preventDefault();
		commitAdd(input.value);
	});

	function commitAdd(value: string): void {
		const trimmed = value.trim();
		if (trimmed.length === 0) return;
		input.value = "";
		commit((current) => addLink(current, trimmed));
		renderChips();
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

	function renderChips(): void {
		preserveFocus(chipRow, drawChips);
	}

	function drawChips(): void {
		chipRow.empty();
		if (links.length === 0) {
			chipRow.createSpan({ cls: "strong-start-empty-state", text: "None yet." });
			return;
		}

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
				if (options.createNote) {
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
				renderChips();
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

	renderChips();

	return {
		setInputValue(value: string) {
			input.value = value;
			input.focus();
		},
	};
}
