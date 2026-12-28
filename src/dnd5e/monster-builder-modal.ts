// Obsidian glue — the 5e Monster Builder modal (M18). Clones the entity
// editor's shape (src/views/home/entity-editor-modal.ts): snapshot before
// open, edit in isolation, write only what changed, one warning before
// overwriting text that also changed on disk, rename on save. This modal is the SINGLE editor for `type: monster` notes — they
// deliberately don't join `EntityKind` (a twelve-field 5e form doesn't belong
// in the shared editor's switch).
//
// The body is the GM's: creation seeds `## Stat block` + `## Notes` once, and
// after that the block only changes via the explicit "Refresh stat block"
// button (pure `replaceSection` on the textarea value — nothing auto-writes).

import { TFile, Notice, type App } from "obsidian";
import { findNote } from "../lib/find-note";
import { preserveFocus } from "../lib/focus-preserve";
import { FormModal } from "../lib/form-modal";
import { dropdownField, textField } from "../lib/form-fields";
import { tryFileOp } from "../lib/notify";
import { asLazy, patchLazyFrontmatter, withEdits } from "../lib/frontmatter";
import { updateNoteSection, writeNoteBody } from "../lib/note-sections";
import { stripFrontmatter } from "../lib/body-split";
import { replaceSection, sectionContent } from "../lib/sections";
import { ABILITY_IDS, MONSTER_FEATURES, MONSTER_ROLES } from "../content/monster-builder";
import { GENERAL_USE_MONSTERS, type MonsterPreset } from "../content/monster-builder-presets";
import { MONSTER_CODEC, readMonsterFm, type MonsterBuildFields, type MonsterFm } from "./monster-schema";
import {
	baselineBuildFor,
	crLabel,
	deriveMonster,
	statsForCr,
	suggestedCrForParty,
	withAttackCount,
} from "./monster-build";
import {
	MONSTER_STAT_BLOCK_HEADING,
	monsterStatBlockMarkdown,
	retuneStatBlock,
	seededMonsterBody,
} from "./monster-markdown";
import { MONSTER_STATS_BY_CR } from "../content/monster-builder";
import { createMonsterNote } from "./monster-files";
import { renameEntityNote } from "../roster/entity-files";
import { markChosen } from "../views/panel-kit";
import type { CampaignModel } from "../campaigns/types";

interface MonsterSnapshot {
	name: string;
	body: string;
	fm: MonsterFm;
}

export interface MonsterBuilderOptions {
	campaign: CampaignModel;
	/** Absent = create mode. */
	existingPath?: string;
	/** Known PC levels — powers the "For the party" CR suggestion. */
	partyLevels?: readonly number[];
	/** Fires after a successful save so callers can link the note (e.g. the
	 * prep Monsters step appending a `[[Name]]` chip). */
	onSaved?: (file: TFile) => void | Promise<void>;
}

/** Order-insensitive equality — manual chip toggles rebuild the array in
 * ABILITY_IDS order, which may not match a role's suggestion order. */
function sameAbilitySet(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && b.every((ability) => a.includes(ability));
}

export async function openMonsterBuilder(app: App, options: MonsterBuilderOptions): Promise<void> {
	let snapshot: MonsterSnapshot | null = null;

	if (options.existingPath) {
		const file = app.vault.getFileByPath(options.existingPath);
		if (!(file instanceof TFile)) {
			new Notice("That note couldn't be found — it may have been moved or deleted.");
			return;
		}
		const raw = await tryFileOp(() => app.vault.cachedRead(file), "Couldn't read that note — check the console for details.");
		if (raw === null) return;
		const lazy = asLazy(app.metadataCache.getFileCache(file)?.frontmatter) ?? {};
		const fm = readMonsterFm(lazy);
		if (!fm) {
			new Notice("That note isn't a readable monster — check its lazyCampaign frontmatter.");
			return;
		}
		snapshot = {
			name: file.basename,
			body: stripFrontmatter(raw),
			fm,
		};
	}

	new MonsterBuilderModal(app, options, snapshot).open();
}

const DEFAULT_CR = 1;

class MonsterBuilderModal extends FormModal {
	protected readonly guardsDraft = true;
	private name: string;
	private body: string;
	private build: MonsterBuildFields;
	private previewEl: HTMLElement | null = null;
	private bodyTextarea: HTMLTextAreaElement | null = null;
	/** The preset whose verbatim stat block seeds the body (create mode only). */
	private preset: MonsterPreset | null = null;
	private staleConfirmed = false;
	/** The fields that the stat block in `body` was written for. Null while the
	 * GM's own text is all there is. */
	private statBlockOf: MonsterBuildFields | null;

	constructor(
		app: App,
		private readonly options: MonsterBuilderOptions,
		private readonly snapshot: MonsterSnapshot | null
	) {
		super(app);
		this.name = snapshot?.name ?? "";
		this.body = snapshot?.body ?? "";
		this.statBlockOf = snapshot?.fm ?? null;
		this.build = snapshot
			? { ...snapshot.fm }
			: (baselineBuildFor(DEFAULT_CR) as MonsterBuildFields);
	}

	/** The form redraws itself, so its fields say less than what it holds. */
	protected draftState(): unknown {
		return [this.name, this.body, this.build, this.preset?.id];
	}

	protected render(): void {
		this.setTitle(this.snapshot ? "Edit monster" : "Build a monster");
		this.contentEl.addClass("strong-start-monster-builder");

		if (!this.snapshot) this.renderStartFrom();

		const nameInput = textField(this.contentEl, {
			name: "Name",
			desc: this.snapshot ? "Renaming updates links to this note everywhere." : undefined,
			placeholder: "Grib the Ogre",
			value: this.name,
			onChange: (value) => {
				this.name = value;
				// The preview card titles itself with the name — without this
				// it shows the stale/"Unnamed monster" title until some other
				// field changes.
				this.updatePreview();
			},
		});
		this.registerFirstInput(nameInput);
		this.bindEnterToSubmit(nameInput, () => this.handleSubmit());

		this.renderCrRow();

		textField(this.contentEl, {
			name: "Flavor",
			desc: "Free size/type line — shown atop the stat block.",
			placeholder: "Large fiend",
			value: this.build.flavor ?? "",
			onChange: (value) => {
				this.build.flavor = value.trim() || undefined;
				this.updatePreview();
			},
		});

		const roleOptions: Record<string, string> = { "": "None" };
		for (const role of MONSTER_ROLES) roleOptions[role.id] = role.name;
		dropdownField(this.contentEl, {
			name: "Role",
			desc: "Tactical role — pre-suggests proficient abilities, never changes the numbers.",
			options: roleOptions,
			value: this.build.role ?? "",
			onChange: (value) => {
				const role = MONSTER_ROLES.find((candidate) => candidate.id === value);
				const outgoing = MONSTER_ROLES.find((candidate) => candidate.id === this.build.role);
				this.build.role = role?.id;
				// Re-seed only while the chips are still un-customized: blank, or
				// exactly the outgoing role's suggestion. A hand-edited set is the
				// GM's ("pre-suggests ... never enforced") and survives role swaps.
				const untouched =
					this.build.abilities.length === 0 ||
					(outgoing !== undefined && sameAbilitySet(this.build.abilities, outgoing.suggestedAbilities));
				if (untouched) {
					this.build.abilities = role ? [...role.suggestedAbilities] : [];
					this.rerender();
					return;
				}
				this.updatePreview();
			},
		});

		this.renderNumberField("Armor class", String(this.build.ac), (num) => {
			this.build.ac = num;
		});
		this.renderNumberField("Save DC", String(this.build.dc), (num) => {
			this.build.dc = num;
		});
		const table = statsForCr(this.build.cr);
		this.renderNumberField(
			"Hit points",
			String(this.build.hp),
			(num) => {
				this.build.hp = num;
			},
			table ? `The table suggests ${table.hpMin}–${table.hpMax} at CR ${crLabel(this.build.cr)}.` : undefined
		);

		const attackOptions: Record<string, string> = {};
		for (let i = 1; i <= 6; i++) attackOptions[String(i)] = String(i);
		dropdownField(this.contentEl, {
			name: "Attacks per round",
			desc: "Changing this re-splits the CR's damage per round across the new count.",
			options: attackOptions,
			value: String(Math.min(6, Math.max(1, this.build.attacks))),
			onChange: (value) => {
				this.build = withAttackCount(this.build, Number(value));
				this.rerender();
			},
		});

		this.renderNumberField("Damage per attack", String(this.build.damagePerAttack), (num) => {
			this.build.damagePerAttack = num;
		});
		textField(this.contentEl, {
			name: "Damage dice",
			desc: "Optional dice equation; empty shows averages only.",
			placeholder: "3d6 + 2",
			value: this.build.damageDice ?? "",
			onChange: (value) => {
				this.build.damageDice = value.trim() || undefined;
				this.updatePreview();
			},
		});
		textField(this.contentEl, {
			name: "Damage types",
			placeholder: "slashing, or fire and cold",
			value: this.build.damageTypes ?? "",
			onChange: (value) => {
				this.build.damageTypes = value.trim() || undefined;
				this.updatePreview();
			},
		});

		this.renderAbilityChips();
		this.renderFeatureList();
		this.renderPreview();
		this.renderBodyEditor();

		const footer = this.contentEl.createDiv({ cls: "strong-start-entity-editor-footer" });
		if (this.snapshot && this.options.existingPath) {
			const openBtn = footer.createEl("button", { text: "Open note" });
			openBtn.addEventListener("click", () => void this.openNoteAndClose());
		}

		this.renderButtons(this.contentEl, {
			ctaText: "Save",
			onSubmit: () => this.handleSubmit(),
		});
	}

	/** Create mode's entry row: the seven general-use presets. */
	private renderStartFrom(): void {
		const wrap = this.contentEl.createDiv({ cls: "strong-start-monster-presets" });
		wrap.createEl("p", {
			cls: "strong-start-hint",
			text: "Start from a general-use stat block, or pick a CR below and build from the table.",
		});
		const row = wrap.createDiv({ cls: "strong-start-monster-presets-row" });
		for (const preset of GENERAL_USE_MONSTERS) {
			const button = row.createEl("button", {
				cls: "strong-start-monster-preset",
				text: `${preset.name} (CR ${crLabel(preset.cr)})`,
				attr: { title: preset.usage },
			});
			button.addEventListener("click", () => {
				this.build = { ...preset.build, abilities: [...preset.build.abilities], features: [...preset.build.features] };
				this.preset = preset;
				this.rerender();
			});
		}
	}

	private renderCrRow(): void {
		const crOptions: Record<string, string> = {};
		for (const line of MONSTER_STATS_BY_CR) {
			crOptions[String(line.cr)] = `CR ${line.label} — ${line.examples.length > 0 ? line.examples.join(", ") : "beyond published monsters"}`;
		}
		const select = dropdownField(this.contentEl, {
			name: "Challenge rating",
			desc: "Changing CR resets the numeric fields to the table baseline for the new CR.",
			options: crOptions,
			value: String(this.build.cr),
			onChange: (value) => this.rebaseline(Number(value)),
		});

		const levels = (this.options.partyLevels ?? []).filter((level) => level >= 1 && level <= 20);
		if (!this.snapshot && levels.length > 0) {
			const suggested = suggestedCrForParty(levels);
			if (suggested !== null) {
				const row = this.contentEl.createDiv({ cls: "strong-start-monster-party-row" });
				const button = row.createEl("button", {
					text: `For the party: CR ${crLabel(suggested)}`,
				});
				row.createSpan({
					cls: "strong-start-hint",
					text: "One monster vs one character, hard — from the table's equivalent character level.",
				});
				button.addEventListener("click", () => {
					select.value = String(suggested);
					this.rebaseline(suggested);
				});
			}
		}
	}

	private rebaseline(cr: number): void {
		const baseline = baselineBuildFor(cr);
		if (!baseline) return;
		this.build = {
			...baseline,
			role: this.build.role,
			flavor: this.build.flavor,
			damageTypes: this.build.damageTypes,
			abilities: this.build.abilities,
			features: this.build.features,
		};
		if (this.preset) {
			this.preset = null;
			new Notice("Preset stat block dropped — the numbers were reset to the CR baseline.");
		}
		new Notice(`Reset to the CR ${crLabel(cr)} baseline.`);
		this.rerender();
	}

	/** Lenient numeric field: invalid input just leaves the last good value. */
	private renderNumberField(name: string, value: string, apply: (num: number) => void, desc?: string): void {
		textField(this.contentEl, {
			name,
			desc,
			value,
			onChange: (raw) => {
				const num = Number(raw.trim());
				if (Number.isFinite(num) && num >= 0) {
					apply(Math.round(num));
					this.updatePreview();
				}
			},
		});
	}

	private renderAbilityChips(): void {
		const row = this.contentEl.createDiv({ cls: "strong-start-monster-abilities" });
		row.createSpan({ cls: "strong-start-monster-field-label", text: "Proficient abilities" });
		for (const ability of ABILITY_IDS) {
			const active = this.build.abilities.includes(ability);
			const chip = row.createEl("button", {
				cls: "strong-start-monster-chip",
				text: ability.toUpperCase(),
			});
			markChosen(chip, active, "aria-pressed");
			chip.addEventListener("click", () => {
				this.build.abilities = active
					? this.build.abilities.filter((candidate) => candidate !== ability)
					: [...ABILITY_IDS.filter((candidate) => this.build.abilities.includes(candidate) || candidate === ability)];
				this.rerender();
			});
		}
	}

	private renderFeatureList(): void {
		const wrap = this.contentEl.createDiv({ cls: "strong-start-monster-features" });
		wrap.createSpan({ cls: "strong-start-monster-field-label", text: "Features" });
		for (const feature of MONSTER_FEATURES) {
			const row = wrap.createDiv({ cls: "strong-start-monster-feature-row" });
			const label = row.createEl("label");
			const checkbox = label.createEl("input", { type: "checkbox" });
			checkbox.checked = this.build.features.includes(feature.id);
			const cost = feature.costsOneAttack ? " (costs one attack)" : "";
			label.createSpan({ text: `${feature.name}${cost}`, attr: { title: feature.text } });
			checkbox.addEventListener("change", () => {
				this.build.features = checkbox.checked
					? [...this.build.features, feature.id]
					: this.build.features.filter((id) => id !== feature.id);
				this.updatePreview();
			});
		}
	}

	private renderPreview(): void {
		this.previewEl = this.contentEl.createDiv({ cls: "strong-start-monster-preview" });
		this.updatePreview();
	}

	private updatePreview(): void {
		if (!this.previewEl) return;
		this.previewEl.empty();
		const derived = deriveMonster(this.build);
		const { build } = derived;
		this.previewEl.createDiv({
			cls: "strong-start-monster-preview-title",
			text: this.name.trim() || "Unnamed monster",
		});
		if (build.flavor) this.previewEl.createDiv({ cls: "strong-start-monster-preview-flavor", text: build.flavor });
		const statLine = this.previewEl.createDiv({ cls: "strong-start-monster-preview-stats" });
		statLine.setText(`AC ${build.ac} · HP ${build.hp} · CR ${crLabel(build.cr)} · save DC ${build.dc}`);
		const attackLine = this.previewEl.createDiv({ cls: "strong-start-monster-preview-stats" });
		if (derived.effectiveAttacks > 0) {
			const dice = build.damageDice ? ` (${build.damageDice})` : "";
			const types = build.damageTypes ? ` ${build.damageTypes}` : "";
			attackLine.setText(
				`${derived.effectiveAttacks} × +${build.profBonus} to hit, ${build.damagePerAttack}${dice}${types} — ${derived.damagePerRound}/round`
			);
		} else {
			attackLine.setText("No attacks left — features carry the whole damage budget.");
		}
		for (const feature of derived.featureLines) {
			const damage = feature.damage !== undefined ? ` About ${feature.damage} damage.` : "";
			this.previewEl.createDiv({
				cls: "strong-start-monster-preview-feature",
				text: `${feature.name}. ${feature.text}${damage}`,
			});
		}
	}

	private renderBodyEditor(): void {
		const wrap = this.contentEl.createDiv({ cls: "strong-start-table-editor-textarea-wrap" });
		wrap.createEl("p", {
			cls: "strong-start-hint",
			text: this.snapshot
				? "The note body. Refresh stat block regenerates only the ## Stat block section from the fields above."
				: "Optional — leave empty to seed ## Stat block and ## Notes automatically on save.",
		});
		this.bodyTextarea = wrap.createEl("textarea", {
			cls: "strong-start-table-editor-textarea",
			attr: { rows: "10", placeholder: "Note body (markdown)" },
		});
		this.bodyTextarea.value = this.body;
		this.bodyTextarea.addEventListener("input", () => {
			this.body = this.bodyTextarea?.value ?? this.body;
		});
		const refresh = wrap.createEl("button", { text: "Refresh stat block" });
		refresh.addEventListener("click", () => {
			const current = this.bodyTextarea?.value ?? "";
			const next =
				current.trim().length === 0
					? this.seededBody().body
					: replaceSection(current, MONSTER_STAT_BLOCK_HEADING, monsterStatBlockMarkdown(deriveMonster(this.build)));
			this.body = next;
			this.statBlockOf = { ...this.build };
			if (this.bodyTextarea) this.bodyTextarea.value = next;
		});
	}

	private rerender(): void {
		preserveFocus(this.contentEl, () => {
			this.contentEl.empty();
			this.render();
		});
	}

	private async openNoteAndClose(): Promise<void> {
		const path = this.options.existingPath;
		const file = path ? findNote(this.app, path) : null;
		if (!(await this.closeUnlessKept())) return;
		if (file) await this.app.workspace.getLeaf(true).openFile(file);
	}

	private normalizedBody(): string {
		return `${this.body.replace(/\s+$/, "")}\n`;
	}

	/** The body a new note gets if the GM writes none. */
	private seededBody(): { body: string; isBehind: boolean } {
		const derived = deriveMonster(this.build);
		if (!this.preset) return { body: seededMonsterBody(derived), isBehind: false };
		const { text, isBehind } = retuneStatBlock(this.preset.body, this.preset.build, this.build);
		return { body: seededMonsterBody(derived, text), isBehind };
	}

	/** The text in the form, its stat block brought up to date with the fields:
	 * what the GM reads at the table has to say what they say. */
	private retunedBody(): { body: string; isBehind: boolean } {
		const body = this.normalizedBody();
		if (!this.statBlockOf) return { body, isBehind: false };
		const current = sectionContent(body, MONSTER_STAT_BLOCK_HEADING);
		const { text, isBehind } = retuneStatBlock(current, this.statBlockOf, this.build);
		return { body: text === current ? body : replaceSection(body, MONSTER_STAT_BLOCK_HEADING, text), isBehind };
	}

	private noticeBehind(): void {
		new Notice('The stat block in the note has text of its own, so not everything in it could be updated. "Refresh stat block" rewrites it.');
	}

	private async handleSubmit(): Promise<void> {
		const name = this.name.trim();
		if (name.length === 0) {
			new Notice("Give the monster a name first.");
			return;
		}

		if (this.snapshot && this.options.existingPath) {
			const saved = await tryFileOp(
				() => this.saveExisting(this.options.existingPath as string, name, this.snapshot as MonsterSnapshot),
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
		new Notice(`Created ${created.basename}.`);
		this.finish();
		await this.options.onSaved?.(created);
	}

	private async saveExisting(path: string, name: string, snapshot: MonsterSnapshot): Promise<boolean> {
		// Found by whatever it is called now: an earlier try may have renamed it.
		let file = findNote(this.app, path);
		if (!file) {
			new Notice("That note couldn't be found — it may have been moved or deleted.");
			return false;
		}

		const bodyEdited = this.body !== snapshot.body;
		if (bodyEdited && !this.staleConfirmed && stripFrontmatter(await this.app.vault.read(file)) !== snapshot.body) {
			this.staleConfirmed = true;
			new Notice("This note's text changed on disk while you were editing — saving again will overwrite it.");
			return false;
		}

		if (name !== snapshot.name && name !== file.basename) {
			const renamed = await renameEntityNote(this.app, file.path, name);
			if (!renamed) return false;
			file = renamed;
		}

		await patchLazyFrontmatter(this.app, file.path, MONSTER_CODEC, (fm) => {
			const { campaign } = snapshot.fm; // not in the form
			return withEdits(fm, snapshot.fm, { ...this.build, campaign });
		});
		let isBehind = false;
		if (bodyEdited) {
			const retuned = this.retunedBody();
			isBehind = retuned.isBehind;
			await writeNoteBody(this.app, file, retuned.body);
		} else {
			await updateNoteSection(this.app, file.path, MONSTER_STAT_BLOCK_HEADING, (current) => {
				const tuned = retuneStatBlock(current, snapshot.fm, this.build);
				isBehind = tuned.isBehind;
				return tuned.text;
			});
		}
		if (isBehind) this.noticeBehind();
		return true;
	}

	private async saveNew(name: string): Promise<TFile> {
		const seeded = this.body.trim().length === 0 ? this.seededBody() : this.retunedBody();
		const file = await createMonsterNote(this.app, this.options.campaign, name, this.build, seeded.body);
		if (seeded.isBehind) this.noticeBehind();
		return file;
	}
}
