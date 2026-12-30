import { FuzzySuggestModal, Notice, type App, type TFolder } from "obsidian";
import { setPackUsed } from "../../campaigns/campaign-files";
import type { CampaignModel } from "../../campaigns/types";
import { currentPath, findNote } from "../../lib/find-note";
import { textField } from "../../lib/form-fields";
import { FormModal } from "../../lib/form-modal";
import { lazyFromText } from "../../lib/frontmatter";
import { canLinkByPath } from "../../lib/note-link";
import { tryFileOp } from "../../lib/notify";
import { isPhone } from "../../lib/platform";
import { toSafeFilename } from "../../lib/slug";
import { ownGeneratorsFolder, ownTablesFolder } from "../../settings/settings";
import { makePackNote, markAsTables, packNotePath, scanFolder, type FolderScan, type PackCandidate } from "../../tables/make-pack";
import { packName, packOf } from "../../tables/packs";
import { tableSize } from "../../tables/roll";
import { renderBoxRow } from "../panel-kit";
import type LazyCampaignPlugin from "../../../main";

/** "Make a pack from a folder" without a folder yet. */
export class PackFolderModal extends FuzzySuggestModal<TFolder> {
	constructor(
		app: App,
		private readonly plugin: LazyCampaignPlugin
	) {
		super(app);
		this.setPlaceholder("Which folder has the tables?");
	}

	/** Not the vault itself: a pack there would take every table there is. */
	getItems(): TFolder[] {
		return this.app.vault.getAllFolders(false);
	}

	getItemText(folder: TFolder): string {
		return folder.path;
	}

	onChooseItem(folder: TFolder): void {
		new MakePackModal(this.app, this.plugin, folder.path).open();
	}
}

interface NoteRow {
	note: PackCandidate;
	box: HTMLInputElement;
}

/**
 * Makes a pack of a folder of ordinary notes: shows which of them hold a table,
 * and marks the ones the GM leaves ticked. In a folder that belongs to a pack
 * already, it adds tables to that one.
 */
export class MakePackModal extends FormModal {
	private name: string;
	/** The pack's note, once there is one. */
	private pack: string | undefined;
	/** It was there before. */
	private isOld = false;
	private rows: NoteRow[] = [];
	/** Redraws the box for all notes. */
	private count: () => void = () => {};
	/** Notes that are tables by now, if others weren't and it is tried again. */
	private readonly done = new Set<string>();
	/** Notes that were tables before. */
	private tablesBefore = 0;
	private useBox: HTMLInputElement | null = null;
	private readonly campaign: CampaignModel | null;

	constructor(
		app: App,
		private readonly plugin: LazyCampaignPlugin,
		private readonly folder: string
	) {
		super(app);
		this.name = toSafeFilename(folder.slice(folder.lastIndexOf("/") + 1));
		this.campaign = plugin.activeCampaign();
	}

	protected render(): void {
		this.setTitle("Make a pack");
		const looking = this.contentEl.createEl("p", { cls: "strong-start-hint", text: `Looking for tables in ${this.folder}…` });
		void scanFolder(this.app, this.plugin.store?.packs() ?? [], this.folder).then((scan) => {
			if (!looking.isConnected) return; // closed meanwhile
			looking.remove();
			this.draw(scan);
		});
	}

	private draw(scan: FolderScan): void {
		const { contentEl } = this;
		this.pack = scan.pack;
		this.isOld = scan.pack !== undefined;
		this.tablesBefore = scan.tables;
		if (scan.pack !== undefined) this.setTitle(`Add tables to ${packName(scan.pack)}`);

		if (!this.isOld) {
			const nameInput = textField(contentEl, {
				name: "Name",
				desc: "Also the name of the pack's note. An ordinary note of that name in this folder becomes the pack's note and keeps its text, unless you tick it below.",
				value: this.name,
				onChange: (value) => {
					this.name = value;
				},
			});
			this.bindEnterToSubmit(nameInput, () => this.handleSubmit());
			// A phone's keyboard would cover the list.
			if (!isPhone(this.app)) nameInput.focus();
		}

		this.renderNotes(contentEl, scan);
		contentEl.createEl("p", {
			cls: "strong-start-hint",
			text: "Notes with rules to look up can be reference cards of this pack instead. There is an entry for that in a note's own menu.",
		});
		if (scan.unreadable.length > 0) {
			contentEl.createEl("p", { cls: "strong-start-hint", text: `Couldn't read ${nameList(scan.unreadable)}. Try again later to add what is in there.` });
		}
		if (this.isOld && this.rows.length === 0) {
			const close = contentEl.createDiv({ cls: "strong-start-form-modal-buttons" }).createEl("button", { text: "Close" });
			close.addEventListener("click", () => this.close());
			close.focus();
			return;
		}
		if (!this.isOld) {
			this.renderWarnings(contentEl, scan);
			this.renderUseBox(contentEl);
		}
		this.renderButtons(contentEl, { ctaText: this.isOld ? "Add tables" : "Make pack", onSubmit: () => this.handleSubmit() });
	}

	/** What making this folder a pack does to the GM's own notes in it. */
	private renderWarnings(contentEl: HTMLElement, { tables, generators, cards }: FolderScan): void {
		const kinds = [
			{ kind: "table", count: tables },
			{ kind: "generator", count: generators },
			{ kind: "reference card", count: cards },
		].filter(({ count }) => count > 0);
		const count = kinds.reduce((sum, each) => sum + each.count, 0);
		if (count > 0) {
			const names = kinds.map(({ kind }) => (count === 1 ? `a ${kind}` : `${kind}s`)).join(" or ");
			const what = count === 1 ? `1 note here is ${names} already. It` : `${count} notes here are ${names} already. They`;
			contentEl.createEl("p", { cls: "strong-start-hint", text: `${what} will belong to this pack, and show only in the campaigns that use it.` });
		}
		const { settings } = this.plugin;
		const saved = [
			{ what: "tables", folder: ownTablesFolder(settings) },
			{ what: "generators", folder: ownGeneratorsFolder(settings) },
		].filter(({ folder }) => `${folder}/`.startsWith(`${this.folder}/`));
		if (saved.length > 0) {
			const what = saved.map((each) => each.what).join(" and ");
			const text = `Your own new ${what} are saved in this folder too, so they would all belong to this pack. Better pick a folder of its own.`;
			contentEl.createEl("p", { cls: "strong-start-hint", text });
		}
	}

	private renderNotes(contentEl: HTMLElement, { candidates, pack, tables }: FolderScan): void {
		if (candidates.length === 0) {
			const isEmpty = pack === undefined && tables === 0;
			const none = isEmpty ? "No notes with tables here yet. You can add tables to the pack later." : "No other notes with tables here.";
			contentEl.createEl("p", { cls: "strong-start-hint", text: none });
			return;
		}
		contentEl.createEl("p", { cls: "strong-start-hint", text: "The notes you tick become tables of this pack. Their text stays as it is." });

		const all = renderBoxRow(contentEl, { name: "" });
		all.label.addClass("strong-start-make-pack-all");
		const list = contentEl.createDiv({ cls: "strong-start-make-pack-list" });
		this.rows = candidates.map((note) => {
			const { box } = renderBoxRow(list, { name: note.name, hint: this.about(note) });
			box.checked = note.isMeant;
			return { note, box };
		});

		this.count = () => {
			const ticked = this.rows.filter(({ box }) => box.checked).length;
			// It ticks and unticks only what can still be changed.
			const open = this.rows.filter(({ box }) => !box.disabled);
			all.box.disabled = open.length === 0;
			all.box.checked = ticked > 0 && open.every(({ box }) => box.checked);
			all.box.indeterminate = !all.box.checked && open.some(({ box }) => box.checked);
			all.nameEl.setText(`${ticked} of ${this.rows.length} ${this.rows.length === 1 ? "note" : "notes"}`);
		};
		all.box.addEventListener("change", () => {
			for (const { box } of this.rows) if (!box.disabled) box.checked = all.box.checked;
			this.count();
		});
		list.addEventListener("change", this.count);
		this.count();
	}

	/** What a note would be as a table, and what the GM may not expect of it. */
	private about({ path, name, rows, dieTables, replaces }: PackCandidate): string {
		const below = path.slice(this.folder.length + 1, -`${name}.md`.length - 1);
		return [
			below,
			dieTables > 0 ? tableSize(rows) : `List of ${rows.length}`,
			dieTables > 1 ? `Only the first of its ${dieTables} tables counts` : "",
			replaces === undefined ? "" : `Replaces the built-in ${replaces}`,
		]
			.filter((part) => part.length > 0)
			.join(" · ");
	}

	/** A new pack's tables show nowhere until a campaign uses it. For an old one
	 * the GM has made that choice. */
	private renderUseBox(contentEl: HTMLElement): void {
		if (!this.campaign) return;
		const row = { name: `Use it in ${this.campaign.name}`, hint: "Other campaigns can choose it on their Foundation tab." };
		this.useBox = renderBoxRow(contentEl, row).box;
		this.useBox.checked = true;
	}

	private async handleSubmit(): Promise<void> {
		const ticked = this.rows.filter(({ note, box }) => box.checked && !this.done.has(note.path)).map(({ note }) => note.path);
		const problem = await this.problem(ticked);
		if (problem !== null) {
			new Notice(problem);
			return;
		}

		// The pack first: its tables would be the GM's own in the meantime.
		const pack =
			this.pack ??
			(await tryFileOp(() => makePackNote(this.app, this.folder, this.name, ticked), "Couldn't make the pack — check the console for details."));
		if (pack === null) return;
		this.pack = pack;

		// At once: a note that is still in the cloud can keep the others waiting.
		const [failed, isUsed] = await Promise.all([markAsTables(this.app, ticked), this.useInCampaign(pack)]);
		for (const path of ticked) if (!failed.includes(path)) this.done.add(path);
		this.lockDone();
		if (failed.length > 0) {
			const names = this.rows.filter(({ note }) => failed.includes(note.path)).map(({ note }) => note.name);
			const rest = this.done.size > 0 ? " The others are tables now." : "";
			const next = this.isClosed
				? "Make a pack from this folder again to add what is missing."
				: "Press the button to try again, or untick what can't be changed.";
			new Notice(`Couldn't make a table of ${nameList(names)}.${rest} ${next}`);
			return;
		}
		if (!isUsed) return;

		const tables = this.done.size + (this.isOld ? 0 : this.tablesBefore);
		const count = `${tables} ${tables === 1 ? "table" : "tables"}`;
		const name = packName(currentPath(this.app, pack));
		new Notice(this.isOld ? `Added ${count} to ${name}.` : `Made the pack ${name} with ${count}.`);
		this.finish();
	}

	/** False if that couldn't be saved. */
	private async useInCampaign(pack: string): Promise<boolean> {
		const { campaign } = this;
		const store = this.plugin.store;
		if (!this.useBox?.checked || this.useBox.disabled || !campaign || !store) return true;
		const saved = await tryFileOp(
			() => setPackUsed(this.app, store, campaign, pack, true),
			`Couldn't have ${campaign.name} use the pack. Try again, or tick it on the Foundation tab.`
		);
		this.useBox.disabled = saved !== null;
		return saved !== null;
	}

	/** What is done can't be undone here. */
	private lockDone(): void {
		for (const { note, box } of this.rows) {
			const isPackNote = note.path === this.pack;
			box.disabled = isPackNote || this.done.has(note.path);
			if (isPackNote) box.checked = false;
		}
		this.count();
		const nameInput = this.contentEl.querySelector<HTMLInputElement>("input[type=text]");
		if (nameInput) nameInput.disabled = true;
	}

	/** Why it can't be done now, for the GM. */
	private async problem(ticked: readonly string[]): Promise<string | null> {
		if (this.pack === undefined && this.name.trim().length === 0) return "Give the pack a name first.";
		if (!(await this.isAsBefore(ticked))) return "This folder or its pack has changed. Close this and start again.";
		if (this.pack === undefined) return this.nameProblem(ticked);
		return this.isOld && ticked.length + this.done.size === 0 ? "Tick a note first." : null;
	}

	/** Whether these notes would still end up in the pack. A sync, or a second
	 * window, can have made, moved or removed one since the folder was read. */
	private async isAsBefore(ticked: readonly string[]): Promise<boolean> {
		const note = this.pack === undefined ? null : findNote(this.app, this.pack);
		if (!this.app.vault.getFolderByPath(this.folder) || (this.pack !== undefined && !note)) return false;
		// A pack made a moment ago isn't in the store yet.
		const packs = [...(this.plugin.store?.packs() ?? []), ...(note ? [note.path] : [])];
		const paths = [`${this.folder}/`, ...ticked.map((path) => currentPath(this.app, path))];
		if (!paths.every((path) => path.startsWith(`${this.folder}/`) && packOf(packs, path) === note?.path)) return false;
		if (!note || this.plugin.store?.packs().includes(note.path)) return true;
		// Just made, or no pack any more. Only then: it can be still in the cloud.
		const text = await this.app.vault.cachedRead(note).catch(() => null);
		return text === null || lazyFromText(text)?.type === "pack";
	}

	/** Its box on Foundation would be off (`cannotLink` in `pack-rows.ts`). */
	private nameProblem(ticked: readonly string[]): string | null {
		if (canLinkByPath(this.folder)) return null;
		const name = packName(packNotePath(this.app, this.folder, this.name, ticked));
		const isShared = this.plugin.store?.packs().some((other) => packName(other).toLowerCase() === name.toLowerCase()) === true;
		return isShared
			? `Another pack is called ${name}, and links can't tell them apart: this folder's name has # ^ | [ or ] in it. Pick another name.`
			: null;
	}
}

/** "A, B, C and 4 more" */
function nameList(names: readonly string[]): string {
	const shown = names.slice(0, 5).join(", ");
	return names.length > 5 ? `${shown} and ${names.length - 5} more` : shown;
}
