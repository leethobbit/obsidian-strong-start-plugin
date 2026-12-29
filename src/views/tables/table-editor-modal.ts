import { Notice, TFile, type App } from "obsidian";
import { FormModal } from "../../lib/form-modal";
import { dropdownField, textField } from "../../lib/form-fields";
import { findNote } from "../../lib/find-note";
import { tryFileOp } from "../../lib/notify";
import { createLazyNote, patchLazyFrontmatter } from "../../lib/frontmatter";
import { ensureFolder, freeNotePath, parentPath } from "../../lib/new-note";
import { ownTablesFolder } from "../../settings/settings";
import { replaceBody, stripFrontmatter } from "../../lib/body-split";
import { toSafeFilename } from "../../lib/slug";
import { rollTable, tableSize } from "../../tables/roll";
import {
	notesLost,
	parseUserTableBody,
	parseWeightedLines,
	renderTableBody,
	renderWeightedLines,
	replaceTableRows,
	sameRows,
} from "../../tables/parse-user-table";
import { packName } from "../../tables/packs";
import { readCategory, TABLE_CODEC, writeTableFm } from "../../tables/table-schema";
import { CATEGORY_LABELS, type RollTable, type TableCategory, type TableRow } from "../../tables/types";
import type LazyCampaignPlugin from "../../../main";

const HELPER_TEXT = "One entry per line. Start a line with 3x to weight it. Use {{table-id}} or {{1d6}} to compose.";

/** Identifies the note being edited — absent when the modal is creating a
 * brand-new table. The name field is locked during edit: it mirrors the
 * note's basename (the display name lives on the filesystem, per
 * `RollTable.name`), and renaming notes is the file explorer's job, not this
 * modal's. */
export interface TableEditorTarget {
	path: string;
	name: string;
	rows: TableRow[];
	category?: TableCategory;
}

/** Only a pack's tables are listed by category. */
const CATEGORY_OPTIONS: Record<string, string> = { "": "None", ...CATEGORY_LABELS };

/**
 * Paste-a-list-and-go custom table editor (docs/plan.md "Tables" screen):
 * name + one big textarea, a live "dN · N entries" footer, and an in-memory
 * preview roll. Creates `<campaignRoot>/Tables/<Name>.md`, one of the GM's own
 * tables, which every campaign shows, or a note in the pack's folder for one of
 * a pack; editing an existing one changes only the lines its entries
 * live on (`replaceTableRows`) — the rest of the note is the GM's.
 */
export class TableEditorModal extends FormModal {
	protected readonly guardsDraft = true;
	private name: string;
	private draft: string;
	private category: TableCategory | undefined;
	/** The entries as the note has them, as far as this dialog knows. */
	private savedRows: readonly TableRow[];
	private staleConfirmed = false;
	/** Entries the GM has been told will take their notes with them. */
	private readonly notesConfirmed = new Set<string>();
	private footerEl!: HTMLElement;
	private previewMount!: HTMLElement;

	constructor(
		app: App,
		private readonly plugin: LazyCampaignPlugin,
		private readonly existing?: TableEditorTarget,
		/** The pack it is in, or is going to be in: its entries mean that pack's
		 * tables first. */
		private readonly pack?: string
	) {
		super(app);
		this.name = existing?.name ?? "";
		this.category = existing?.category;
		this.savedRows = existing?.rows ?? [];
		this.draft = renderWeightedLines(this.savedRows);
	}

	protected render(): void {
		this.setTitle(this.existing ? "Edit table" : this.pack === undefined ? "New table" : `New table in ${packName(this.pack)}`);

		const nameInput = textField(this.contentEl, {
			name: "Name",
			desc: this.existing ? "Rename the note from the file explorer to change this." : undefined,
			placeholder: "Rumors at the inn",
			value: this.name,
			onChange: (value) => {
				this.name = value;
			},
		});
		if (this.existing) nameInput.disabled = true;
		else this.registerFirstInput(nameInput);
		if (this.pack !== undefined) {
			dropdownField(this.contentEl, {
				name: "Category",
				desc: "The heading it goes under in the pack's list.",
				options: CATEGORY_OPTIONS,
				value: this.category ?? "",
				onChange: (value) => {
					this.category = readCategory(value);
				},
			});
		}

		const textareaWrap = this.contentEl.createDiv({ cls: "strong-start-table-editor-textarea-wrap" });
		textareaWrap.createEl("p", { cls: "strong-start-hint", text: HELPER_TEXT });
		const textarea = textareaWrap.createEl("textarea", {
			cls: "strong-start-table-editor-textarea",
			attr: { rows: "12", "aria-label": "Entries" },
		});
		textarea.value = this.draft;
		if (this.existing) this.registerFirstInput(textarea);
		textarea.addEventListener("input", () => {
			this.draft = textarea.value;
			this.updateFooter();
		});

		this.footerEl = textareaWrap.createDiv({ cls: "strong-start-hint strong-start-table-editor-footer" });
		this.updateFooter();

		const previewRow = this.contentEl.createDiv({ cls: "strong-start-table-editor-preview-row" });
		const previewBtn = previewRow.createEl("button", { text: "Preview roll" });
		previewBtn.addEventListener("click", () => this.previewRoll());
		this.previewMount = previewRow.createDiv({ cls: "strong-start-table-editor-preview-result" });

		this.bindEnterToSubmit(nameInput, () => this.handleSubmit());
		this.renderButtons(this.contentEl, {
			ctaText: "Save table",
			onSubmit: () => this.handleSubmit(),
		});
	}

	private draftRows(): TableRow[] {
		return parseWeightedLines(this.draft);
	}

	private updateFooter(): void {
		const rows = this.draftRows();
		if (rows.length === 0) {
			this.footerEl.setText("No entries yet");
			return;
		}
		this.footerEl.setText(tableSize(rows));
	}

	private previewRoll(): void {
		const rows = this.draftRows();
		this.previewMount.empty();
		if (rows.length === 0) {
			this.previewMount.setText("Nothing to roll there yet.");
			return;
		}
		// With its pack, so that a name in braces means here what it will mean.
		const draft: RollTable = { id: "draft", name: "Draft", source: "user", rows, pack: this.pack };
		const registry = this.plugin.tables;
		const result = registry && rollTable(draft, registry, this.plugin.rng);
		this.previewMount.setText(result?.text ?? "Nothing to roll there yet.");
	}

	private async handleSubmit(): Promise<void> {
		const rows = this.draftRows();
		if (rows.length === 0) {
			new Notice("Add at least one entry first.");
			return;
		}

		if (this.existing) {
			const existing = this.existing;
			const ok = await tryFileOp(
				() => this.saveExisting(existing, rows),
				"Couldn't save that table — check the console for details."
			);
			if (!ok) return;
			new Notice(`Saved ${existing.name}.`);
			this.finish();
			return;
		}

		const name = this.name.trim();
		if (name.length === 0) {
			new Notice("Give the table a name first.");
			return;
		}
		const file = await tryFileOp(() => this.saveNew(name, rows), "Couldn't create the table — check the console for details.");
		if (!file) return;
		new Notice(`Created ${file.basename}.`);
		this.finish();
	}

	private async saveNew(name: string, rows: TableRow[]): Promise<TFile> {
		const folder = await this.folderForNew();
		const safeName = toSafeFilename(name);
		const path = freeNotePath(this.app, folder, safeName);
		return createLazyNote(this.app, path, writeTableFm({ category: this.category }), renderTableBody(safeName, rows));
	}

	private async folderForNew(): Promise<string> {
		if (this.pack === undefined) return ensureFolder(this.app, ownTablesFolder(this.plugin.settings));
		const pack = findNote(this.app, this.pack);
		if (!pack) throw new Error(`Pack note not found: ${this.pack}`);
		return parentPath(pack.path);
	}

	/** Returns false when nothing was written (the Notice says why). */
	private async saveExisting(existing: TableEditorTarget, rows: TableRow[]): Promise<boolean> {
		const file = this.app.vault.getFileByPath(existing.path);
		if (!(file instanceof TFile)) {
			throw new Error(`Table note not found: ${existing.path}`);
		}
		let refusal: string | null = null;
		let written: readonly TableRow[] = this.savedRows;
		await this.app.vault.process(file, (raw) => {
			const body = stripFrontmatter(raw);
			// The entries changed since the editor opened (sync, split-pane
			// edit) — one warning, then the next Save wins deliberately.
			if (!this.staleConfirmed && !sameRows(parseUserTableBody(body), this.savedRows)) {
				this.staleConfirmed = true;
				refusal = "This table changed on disk while you were editing — saving again will overwrite its entries.";
				return raw;
			}
			const lost = notesLost(body, rows).filter((entry) => !this.notesConfirmed.has(entry));
			if (lost.length > 0) {
				lost.forEach((entry) => this.notesConfirmed.add(entry));
				refusal = `You wrote notes under "${lost.join('", "')}" — saving again will delete them along with the entry.`;
				return raw;
			}
			const next = replaceTableRows(body, rows);
			if (next === null) {
				refusal = "This table uses die ranges, so an entry can't have weight 0. Remove the entry instead.";
				return raw;
			}
			written = parseUserTableBody(next);
			return replaceBody(raw, next);
		});
		if (refusal !== null) {
			new Notice(refusal);
			return false;
		}
		this.savedRows = written; // so that trying the rest again isn't "changed on disk"
		const { category } = this;
		if (category !== existing.category) await patchLazyFrontmatter(this.app, file.path, TABLE_CODEC, (fm) => ({ ...fm, category }));
		return true;
	}
}
