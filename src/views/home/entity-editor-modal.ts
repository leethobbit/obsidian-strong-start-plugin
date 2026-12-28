// Obsidian glue — the shared entity editor (docs/plan.md M17: "never leave
// the plugin to prep"). One modal, discriminated by entity kind, that creates
// and fully edits PC/NPC/location/quest notes: frontmatter fields through the
// per-type codecs plus the whole freeform body as one textarea. Clones the
// `TableEditorModal` pattern — a modal snapshots the note on open, edits in
// isolation, and writes on save, completely outside the store-notification
// render path, so none of the prep board's focus-preserve machinery applies.
// A save writes only the fields changed in the form (`withEdits`), and the
// body only if it was edited.
//
// Deliberately NOT self-write-marked: open panels (World list, roster, chips)
// should re-render on the save's metadataCache echo.

import { TFile, Notice, type App } from "obsidian";
import { findNote } from "../../lib/find-note";
import { FormModal } from "../../lib/form-modal";
import { dropdownField, textField } from "../../lib/form-fields";
import { tryFileOp } from "../../lib/notify";
import { asLazy, patchLazyFrontmatter, withEdits, type LazyCodec } from "../../lib/frontmatter";
import { campaignLink } from "../../lib/note-link";
import { writeNoteBody } from "../../lib/note-sections";
import { stripFrontmatter } from "../../lib/body-split";
import {
	LOCATION_CODEC,
	NPC_CODEC,
	PC_CODEC,
	QUEST_CODEC,
	readNpcFm,
	readPcFm,
	readQuestFm,
	type NpcFm,
	type PcFm,
	type QuestFm,
} from "../../roster/entity-schema";
import {
	createLocationNote,
	createNpcNote,
	createPcNote,
	createQuestNote,
	renameEntityNote,
} from "../../roster/entity-files";
import type { CampaignModel } from "../../campaigns/types";

export type EntityKind = "pc" | "npc" | "location" | "quest";

const KIND_LABELS: Record<EntityKind, string> = {
	pc: "character",
	npc: "NPC",
	location: "location",
	quest: "quest",
};

const BODY_HINTS: Partial<Record<EntityKind, string>> = {
	pc: "Freeform — goals, bonds, spotlight ideas.",
	npc: "Freeform — appearance, motivation, secrets.",
	location: "Keep the three fantastic aspects as bullets under ## Aspects.",
	quest: "Freeform — hook, twist, how it ends.",
};

/** Everything the form can hold, for whichever kind it is showing. */
interface EntityForm {
	name: string;
	body: string;
	player: string;
	role: string;
	levelText: string;
	location: string;
	npcStatus: "alive" | "dead";
	questStatus: "open" | "done";
}

const BLANK_FORM: EntityForm = {
	name: "",
	body: "",
	player: "",
	role: "",
	levelText: "",
	location: "",
	npcStatus: "alive",
	questStatus: "open",
};

function isEntityKind(value: unknown): value is EntityKind {
	return typeof value === "string" && Object.hasOwn(KIND_LABELS, value);
}

export interface EntityEditorOptions {
	kind: EntityKind;
	campaign: CampaignModel;
	/** Absent = create mode. */
	existingPath?: string;
}

/**
 * Load the target note (edit mode) and open the editor. The async read
 * happens BEFORE `.open()` so `render()` stays synchronous like every other
 * `FormModal`.
 */
export async function openEntityEditor(app: App, options: EntityEditorOptions): Promise<void> {
	let opened: EntityForm | null = null;
	let kind = options.kind;

	if (options.existingPath) {
		const file = app.vault.getFileByPath(options.existingPath);
		if (!(file instanceof TFile)) {
			new Notice("That note couldn't be found — it may have been moved or deleted.");
			return;
		}
		const raw = await tryFileOp(() => app.vault.cachedRead(file), "Couldn't read that note — check the console for details.");
		if (raw === null) return;
		const lazy = asLazy(app.metadataCache.getFileCache(file)?.frontmatter) ?? {};
		// A chip can link any note: edit it as what it is.
		if (typeof lazy.type === "string" && !isEntityKind(lazy.type)) {
			new Notice(`${file.basename} isn't a character, NPC, location or quest.`);
			return;
		}
		if (isEntityKind(lazy.type)) kind = lazy.type;
		const pc = readPcFm(lazy);
		const npc = readNpcFm(lazy);
		const quest = readQuestFm(lazy);
		opened = {
			name: file.basename,
			body: stripFrontmatter(raw),
			player: pc?.player ?? "",
			role: (kind === "pc" ? pc?.role : npc?.role) ?? "",
			levelText: pc?.level !== undefined ? String(pc.level) : "",
			location: npc?.location ?? "",
			npcStatus: npc?.status ?? "alive",
			questStatus: quest?.status ?? "open",
		};
	}

	new EntityEditorModal(app, { ...options, kind }, opened).open();
}

class EntityEditorModal extends FormModal {
	protected readonly guardsDraft = true;
	private readonly form: EntityForm;
	/** Set after the first stale-body warning; the next Save overwrites. */
	private staleConfirmed = false;

	constructor(
		app: App,
		private readonly options: EntityEditorOptions,
		/** The note as the form opened with it. Null = create mode. */
		private readonly opened: EntityForm | null
	) {
		super(app);
		this.form = { ...(opened ?? BLANK_FORM) };
	}

	protected render(): void {
		const kind = this.options.kind;
		const label = KIND_LABELS[kind];
		this.setTitle(this.opened ? `Edit ${label}` : `New ${label}`);

		const nameInput = textField(this.contentEl, {
			name: "Name",
			desc: this.opened ? "Renaming updates links to this note everywhere." : undefined,
			placeholder: kind === "quest" ? "Clear the Lonely Torch" : "Name",
			value: this.form.name,
			onChange: (value) => {
				this.form.name = value;
			},
		});
		this.registerFirstInput(nameInput);
		this.bindEnterToSubmit(nameInput, () => this.handleSubmit());

		if (kind === "pc") {
			textField(this.contentEl, {
				name: "Player",
				value: this.form.player,
				onChange: (value) => {
					this.form.player = value;
				},
			});
			textField(this.contentEl, {
				name: "Role",
				placeholder: "wizard",
				value: this.form.role,
				onChange: (value) => {
					this.form.role = value;
				},
			});
			textField(this.contentEl, {
				name: "Level",
				desc: "1–20, or empty for unset (the encounter benchmark then uses its manual override).",
				value: this.form.levelText,
				onChange: (value) => {
					this.form.levelText = value;
				},
			});
		}

		if (kind === "npc") {
			textField(this.contentEl, {
				name: "Role",
				placeholder: "fence",
				value: this.form.role,
				onChange: (value) => {
					this.form.role = value;
				},
			});
			textField(this.contentEl, {
				name: "Location",
				desc: "Use [[Location name]] to link a location note.",
				value: this.form.location,
				onChange: (value) => {
					this.form.location = value;
				},
			});
			dropdownField(this.contentEl, {
				name: "Status",
				options: { alive: "Alive", dead: "Dead" },
				value: this.form.npcStatus,
				onChange: (value) => {
					this.form.npcStatus = value === "dead" ? "dead" : "alive";
				},
			});
		}

		if (kind === "quest") {
			dropdownField(this.contentEl, {
				name: "Status",
				options: { open: "Open", done: "Done" },
				value: this.form.questStatus,
				onChange: (value) => {
					this.form.questStatus = value === "done" ? "done" : "open";
				},
			});
		}

		const bodyWrap = this.contentEl.createDiv({ cls: "strong-start-table-editor-textarea-wrap" });
		const hint = BODY_HINTS[kind];
		if (hint) bodyWrap.createEl("p", { cls: "strong-start-hint", text: hint });
		const textarea = bodyWrap.createEl("textarea", {
			cls: "strong-start-table-editor-textarea",
			attr: { rows: "12", placeholder: "Note body (markdown)" },
		});
		textarea.value = this.form.body;
		textarea.addEventListener("input", () => {
			this.form.body = textarea.value;
		});

		const buttonRow = this.contentEl.createDiv({ cls: "strong-start-entity-editor-footer" });
		if (this.opened && this.options.existingPath) {
			const openBtn = buttonRow.createEl("button", { text: "Open note" });
			openBtn.addEventListener("click", () => void this.openNoteAndClose());
		}

		this.renderButtons(this.contentEl, {
			ctaText: "Save",
			onSubmit: () => this.handleSubmit(),
		});
	}

	private async openNoteAndClose(): Promise<void> {
		const path = this.options.existingPath;
		if (!(await this.closeUnlessKept())) return;
		const file = path ? findNote(this.app, path) : null;
		if (file) await this.app.workspace.getLeaf(true).openFile(file);
	}

	private normalizedBody(): string {
		return `${this.form.body.replace(/\s+$/, "")}\n`;
	}

	private async handleSubmit(): Promise<void> {
		const name = this.form.name.trim();
		if (name.length === 0) {
			new Notice(`Give the ${KIND_LABELS[this.options.kind]} a name first.`);
			return;
		}

		if (this.opened && this.options.existingPath) {
			const saved = await tryFileOp(
				() => this.saveExisting(this.options.existingPath as string, name, this.opened as EntityForm),
				"Couldn't save that note — check the console for details."
			);
			if (!saved) return;
			new Notice(`Saved ${name}.`);
			this.finish();
			return;
		}

		const created = await tryFileOp(
			() => this.saveNew(name),
			"Couldn't create that note — check the console for details."
		);
		if (!created) return;
		new Notice(`Created ${name}.`);
		this.finish();
	}

	/** Strictly sequential: staleness check → rename → frontmatter → body,
	 * every later step against the (possibly renamed) same TFile. Returns
	 * false only for the abort paths that already surfaced their own Notice. */
	private async saveExisting(path: string, name: string, opened: EntityForm): Promise<boolean> {
		// Found by whatever it is called now: an earlier try may have renamed it.
		let file = findNote(this.app, path);
		if (!file) {
			new Notice("That note couldn't be found — it may have been moved or deleted.");
			return false;
		}

		// The text was edited both here and on disk since the modal opened
		// (sync, split-pane edit) — one warning, then the GM's next Save wins
		// deliberately.
		const bodyEdited = this.form.body !== opened.body;
		if (bodyEdited && !this.staleConfirmed && stripFrontmatter(await this.app.vault.read(file)) !== opened.body) {
			this.staleConfirmed = true;
			new Notice("This note's text changed on disk while you were editing — saving again will overwrite it.");
			return false;
		}

		if (name !== opened.name && name !== file.basename) {
			const renamed = await renameEntityNote(this.app, file.path, name);
			if (!renamed) return false; // collision/abort already Notice'd
			file = renamed;
		}

		switch (this.options.kind) {
			case "pc":
				await this.saveFields(file, PC_CODEC, pcFields(opened), pcFields(this.form));
				break;
			case "npc":
				await this.saveFields(file, NPC_CODEC, npcFields(opened), npcFields(this.form));
				break;
			case "location":
				await this.saveFields(file, LOCATION_CODEC, {}, {});
				break;
			case "quest":
				await this.saveFields(file, QUEST_CODEC, questFields(opened), questFields(this.form));
				break;
		}
		if (bodyEdited) await writeNoteBody(this.app, file, this.normalizedBody());
		return true;
	}

	/** A note without a campaign link gets one: it was opened from this campaign. */
	private async saveFields<T extends object>(
		file: TFile,
		codec: LazyCodec<T>,
		before: Partial<T>,
		after: Partial<T>
	): Promise<void> {
		await patchLazyFrontmatter(this.app, file.path, codec, (fm) => withEdits(fm, before, after), {
			campaign: campaignLink(this.app, this.options.campaign),
		});
	}

	private async saveNew(name: string): Promise<TFile> {
		const app = this.app;
		const campaign = this.options.campaign;
		const body = this.normalizedBody();

		switch (this.options.kind) {
			case "pc":
				return createPcNote(app, campaign, name, this.form.player.trim(), body, pcFields(this.form));
			case "npc":
				return createNpcNote(app, campaign, name, body, npcFields(this.form));
			case "location":
				return createLocationNote(app, campaign, name, body);
			case "quest":
				return createQuestNote(app, campaign, name, body, questFields(this.form));
		}
	}
}

function pcFields(form: EntityForm): Omit<PcFm, "campaign"> {
	return {
		player: form.player.trim() || undefined,
		role: form.role.trim() || undefined,
		level: parseLevel(form.levelText),
	};
}

function npcFields(form: EntityForm): Omit<NpcFm, "campaign"> {
	return {
		role: form.role.trim() || undefined,
		location: form.location.trim() || undefined,
		status: form.npcStatus,
	};
}

function questFields(form: EntityForm): Omit<QuestFm, "campaign"> {
	return { status: form.questStatus };
}

/** Lenient like the codec's own level reader: empty/invalid → unset. */
function parseLevel(text: string): number | undefined {
	const trimmed = text.trim();
	if (trimmed.length === 0) return undefined;
	const num = Number(trimmed);
	if (!Number.isFinite(num)) return undefined;
	const rounded = Math.round(num);
	return rounded >= 1 && rounded <= 20 ? rounded : undefined;
}
