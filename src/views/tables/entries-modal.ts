import { Notice, type App, type TFile } from "obsidian";
import { replaceBody, stripFrontmatter } from "../../lib/body-split";
import { findNote } from "../../lib/find-note";
import { textField } from "../../lib/form-fields";
import { FormModal } from "../../lib/form-modal";
import { createLazyNote } from "../../lib/frontmatter";
import { ensureFolder, freeNotePath, parentPath } from "../../lib/new-note";
import { tryFileOp } from "../../lib/notify";
import { toSafeFilename } from "../../lib/slug";
import { packName } from "../../tables/packs";
import {
	notesLost,
	parseUserTableBody,
	parseWeightedLines,
	renderTableBody,
	renderWeightedLines,
	replaceTableRows,
	sameRows,
	type RowsIn,
} from "../../tables/parse-user-table";
import type { TableRow } from "../../tables/types";
import type LazyCampaignPlugin from "../../../main";

/** The note being edited — absent when the dialog is creating a new one. The
 * name field is locked during edit: it mirrors the note's basename (the display
 * name lives on the filesystem, per `RollTable.name`), and renaming notes is the
 * file explorer's job, not this dialog's. */
export interface EntriesTarget {
	path: string;
	name: string;
	rows: TableRow[];
}

/** What a table's dialog and a generator's say of their own. */
export interface EntriesWords {
	/** "table" */
	what: string;
	/** Above the big field. */
	help: string;
	/** What one line of it is, and more of them: "entry", "Entries". */
	line: string;
	lines: string;
	exampleName: string;
}

/**
 * Paste-a-list-and-go editor for a note that is a list of entries (docs/plan.md
 * "Tables" screen): name + one big textarea, a live footer, and an in-memory
 * preview roll. Creates a note in the GM's own folder, which every campaign
 * shows, or in the pack's folder for one of a pack; editing an existing one
 * changes only the lines its entries live on (`replaceTableRows`) — the rest of
 * the note is the GM's.
 */
export abstract class EntriesModal extends FormModal {
	protected readonly guardsDraft = true;
	/** Where the note's entries can be. */
	protected readonly rowsIn: RowsIn = "die table or list";
	protected textarea!: HTMLTextAreaElement;
	private name: string;
	private draft: string;
	/** The entries as the note has them, as far as this dialog knows. */
	private savedRows: readonly TableRow[];
	private staleConfirmed = false;
	/** Entries the GM has been told will take their notes with them. */
	private readonly notesConfirmed = new Set<string>();
	private footerEl!: HTMLElement;
	private previewMount!: HTMLElement;

	constructor(
		app: App,
		protected readonly plugin: LazyCampaignPlugin,
		private readonly words: EntriesWords,
		protected readonly existing: EntriesTarget | undefined,
		/** The pack it is in, or is going to be in: its entries mean that pack's
		 * tables first. */
		protected readonly pack: string | undefined
	) {
		super(app);
		this.name = existing?.name ?? "";
		this.savedRows = existing?.rows ?? [];
		this.draft = renderWeightedLines(this.savedRows);
	}

	/** The fields between the name and the entries. */
	protected abstract renderFields(): void;
	/** What can be done below the entries. */
	protected renderBelow?(container: HTMLElement): void;
	/** What it says below the entries about them. */
	protected abstract about(rows: readonly TableRow[]): string;
	/** One roll of them, null if there is nothing to roll. */
	protected abstract preview(rows: TableRow[]): string | null;
	/** The folder for a new one that is in no pack. */
	protected abstract ownFolder(): string;
	/** `lazyCampaign` of a new one. */
	protected abstract frontmatter(): Record<string, unknown>;
	/** Save what the form changed besides the entries. */
	protected abstract saveFields(path: string): Promise<void>;

	protected render(): void {
		const { what, help, lines, exampleName } = this.words;
		this.setTitle(this.existing ? `Edit ${what}` : this.pack === undefined ? `New ${what}` : `New ${what} in ${packName(this.pack)}`);

		const nameInput = textField(this.contentEl, {
			name: "Name",
			desc: this.existing ? "Rename the note from the file explorer to change this." : undefined,
			placeholder: exampleName,
			value: this.name,
			onChange: (value) => {
				this.name = value;
			},
		});
		if (this.existing) nameInput.disabled = true;
		else this.registerFirstInput(nameInput);
		this.renderFields();

		const textareaWrap = this.contentEl.createDiv({ cls: "strong-start-table-editor-textarea-wrap" });
		textareaWrap.createEl("p", { cls: "strong-start-hint", text: help });
		this.textarea = textareaWrap.createEl("textarea", {
			cls: "strong-start-table-editor-textarea",
			attr: { rows: "12", "aria-label": lines },
		});
		this.textarea.value = this.draft;
		if (this.existing) this.registerFirstInput(this.textarea);
		this.textarea.addEventListener("input", () => this.takeDraft());

		this.footerEl = textareaWrap.createDiv({ cls: "strong-start-hint strong-start-table-editor-footer" });
		this.takeDraft();

		const previewRow = this.contentEl.createDiv({ cls: "strong-start-table-editor-preview-row" });
		this.renderBelow?.(previewRow);
		const previewBtn = previewRow.createEl("button", { text: "Preview roll" });
		previewBtn.addEventListener("click", () => {
			const rows = this.draftRows();
			const result = rows.length === 0 ? null : this.preview(rows);
			this.previewMount.setText(result ?? "Nothing to roll there yet.");
		});
		this.previewMount = previewRow.createDiv({ cls: "strong-start-table-editor-preview-result" });

		this.bindEnterToSubmit(nameInput, () => this.handleSubmit());
		this.renderButtons(this.contentEl, {
			ctaText: `Save ${what}`,
			onSubmit: () => this.handleSubmit(),
		});
	}

	private draftRows(): TableRow[] {
		return parseWeightedLines(this.draft);
	}

	/** After each change of the text. */
	protected takeDraft(): void {
		this.draft = this.textarea.value;
		const rows = this.draftRows();
		this.footerEl.setText(rows.length === 0 ? `No ${this.words.lines.toLowerCase()} yet` : this.about(rows));
	}

	private async handleSubmit(): Promise<void> {
		const { what, line } = this.words;
		const rows = this.draftRows();
		if (rows.length === 0) {
			new Notice(`Add at least one ${line} first.`);
			return;
		}

		if (this.existing) {
			const existing = this.existing;
			const ok = await tryFileOp(
				() => this.saveExisting(existing, rows),
				`Couldn't save that ${what} — check the console for details.`
			);
			if (!ok) return;
			new Notice(`Saved ${existing.name}.`);
			this.finish();
			return;
		}

		const name = this.name.trim();
		if (name.length === 0) {
			new Notice(`Give the ${what} a name first.`);
			return;
		}
		const file = await tryFileOp(() => this.saveNew(name, rows), `Couldn't create the ${what} — check the console for details.`);
		if (!file) return;
		new Notice(`Created ${file.basename}.`);
		this.finish();
	}

	private async saveNew(name: string, rows: TableRow[]): Promise<TFile> {
		const folder = await this.folderForNew();
		const safeName = toSafeFilename(name);
		const path = freeNotePath(this.app, folder, safeName);
		return createLazyNote(this.app, path, this.frontmatter(), renderTableBody(safeName, rows));
	}

	private async folderForNew(): Promise<string> {
		if (this.pack === undefined) return ensureFolder(this.app, this.ownFolder());
		const pack = findNote(this.app, this.pack);
		if (!pack) throw new Error(`Pack note not found: ${this.pack}`);
		return parentPath(pack.path);
	}

	/** Returns false when nothing was written (the Notice says why). */
	private async saveExisting(existing: EntriesTarget, rows: TableRow[]): Promise<boolean> {
		const file = findNote(this.app, existing.path);
		if (!file) throw new Error(`Note not found: ${existing.path}`);
		const { rowsIn } = this;
		const { what, line, lines } = this.words;
		let refusal: string | null = null;
		let written: readonly TableRow[] = this.savedRows;
		await this.app.vault.process(file, (raw) => {
			const body = stripFrontmatter(raw);
			// The entries changed since the editor opened (sync, split-pane
			// edit) — one warning, then the next Save wins deliberately.
			if (!this.staleConfirmed && !sameRows(parseUserTableBody(body, rowsIn), this.savedRows)) {
				this.staleConfirmed = true;
				refusal = `This ${what} changed on disk while you were editing — saving again will overwrite its ${lines.toLowerCase()}.`;
				return raw;
			}
			const lost = notesLost(body, rows, rowsIn).filter((entry) => !this.notesConfirmed.has(entry));
			if (lost.length > 0) {
				lost.forEach((entry) => this.notesConfirmed.add(entry));
				refusal = `You wrote notes under "${lost.join('", "')}" — saving again will delete them along with the ${line}.`;
				return raw;
			}
			const next = replaceTableRows(body, rows, rowsIn);
			if (next === null) {
				refusal = `This ${what} uses die ranges, so an entry can't have weight 0. Remove the entry instead.`;
				return raw;
			}
			written = parseUserTableBody(next, rowsIn);
			return replaceBody(raw, next);
		});
		if (refusal !== null) {
			new Notice(refusal);
			return false;
		}
		this.savedRows = written; // so that trying the rest again isn't "changed on disk"
		await this.saveFields(file.path);
		return true;
	}
}
