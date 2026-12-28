import { Component, debounce, Notice, setIcon } from "obsidian";
import { renderMarkdown } from "../../lib/rendered-text";
import { currentPath, isSameNote } from "../../lib/find-note";
import { updateNoteSection } from "../../lib/note-sections";
import { SectionSaver } from "../../lib/section-saver";
import { PendingWrites } from "../../lib/pending-writes";
import { sectionContent } from "../../lib/sections";
import { DeferredRebuildQueue, focusRegion, isEditingWithin, preserveFocus } from "../../lib/focus-preserve";
import { beginSelfWrite, isSelfWrite } from "../../lib/self-write";
import { tryFileOp } from "../../lib/notify";
import { UnreadableNote } from "../../lib/unreadable-note";
import { lazyFromText, patchLazyFrontmatter } from "../../lib/frontmatter";
import { CAMPAIGN_CODEC } from "../../campaigns/campaign-schema";
import { readCampaignBody } from "../../campaigns/campaign-files";
import {
	addFront,
	parseFronts,
	removeFront,
	renameFront,
	setFrontLine,
	setFrontPortent,
	storedFrontLine,
	storedFrontName,
	togglePortentByText,
	type Front,
	type FrontPortent,
	type FrontRef,
} from "../../campaigns/fronts";
import { renderHint } from "../../help/hint";
import { renderEmptyState, renderEmptyStateAction, renderOpening } from "../panel-kit";
import { renderFrontsHint } from "./fronts-hint";
import { renderInspireControl, type RegisterDomEvent } from "../roll-chip";
import { renderListSectionEditor, type SectionEditorCtx } from "../prep/steps/list-section-editor";
import { rollTable } from "../../tables/roll";
import type { RollResult } from "../../tables/types";
import type { CampaignModel } from "../../campaigns/types";
import type { LazyCampaignView } from "../lazy-view";

const PITCH_HEADING = "Campaign pitch";
const TRUTHS_HEADING = "Six truths";
const FRONTS_HEADING = "Fronts";
const HOUSE_RULES_HEADING = "House rules";
const PITCH_TABLE_ID = "campaign-pitches";
const TRUTHS_TABLE_ID = "campaign-truths";

/** A field of the front cards or the details card. */
interface CardField {
	input: HTMLInputElement;
	/** What it edits, and the text the note holds for that. */
	edits: () => string;
	/** Show text that couldn't be saved, as if it had just been typed. */
	putBack: (typed: string) => void;
}

/** A field with text its note couldn't take. */
interface FailedSave {
	path: string;
	edits: () => string;
	retry: () => void;
}

/** What a front-card input edits. */
interface FrontField {
	/** The text the note holds for it, i.e. as of the last save that worked. */
	stored: string;
	/** How the note will hold what was typed. */
	storedAs: (value: string) => string;
	edit: (section: string, from: string, to: string) => string | null;
	onTyped?: () => void;
	onSaved?: (stored: string) => void;
}

/**
 * The Home / Foundation sub-tab: a read/edit view of the campaign note's
 * `## Campaign pitch` / `## Six truths` / `## Fronts` body sections, using the
 * same section-write + focus-preserve/self-write machinery as the prep board
 * (AGENTS.md risk #2). Mounted by `home-panel.ts` into a container it owns and
 * reuses across re-renders (never emptied by anyone else).
 */
export class FoundationPanel {
	private containerEl: HTMLElement | null = null;
	private campaign: CampaignModel | null = null;
	private bodyText = "";

	private editingPitch = false;
	private editingHouseRules = false;
	private fronts: Front[] = [];
	/** The cards on screen, in the note's order, named as they were last saved. */
	private frontCards: Array<{ ref: FrontRef; el: HTMLElement; drawActions?: () => void }> = [];
	/** The front that asks "Remove this front?", and what the note says about it
	 * (null until the next redraw). */
	private confirmingDelete: { ref: FrontRef; text: string | null } | null = null;

	private pitchMdComponent: Component | null = null;
	private houseRulesMdComponent: Component | null = null;
	private readonly pending = new PendingWrites();
	private readonly sections: SectionSaver;
	private frontsWriteQueue: Promise<unknown> = Promise.resolve();
	/** The fields on screen. */
	private fields: CardField[] = [];
	private readonly failedFieldSaves = new Map<HTMLInputElement, FailedSave>();
	/** The campaign's system as the note has it. */
	private system = "";
	/** The campaign note the cards on screen were drawn from. */
	private drawnPath: string | null = null;
	private readonly unreadable = new UnreadableNote();
	private rebuildQueue: DeferredRebuildQueue | null = null;

	constructor(private readonly view: LazyCampaignView) {
		this.sections = new SectionSaver(view.app, this.pending);
		view.register(() => {
			for (const { retry } of [...this.failedFieldSaves.values()]) retry();
		});
	}

	render(container: HTMLElement, changedPaths?: ReadonlySet<string>): void {
		const plugin = this.view.plugin;
		const campaign = plugin.activeCampaign();
		const campaignChanged = !this.campaign || this.campaign.path !== campaign?.path;

		if (container !== this.containerEl) {
			this.containerEl = container;
			this.drawnPath = null;
			this.rebuildQueue = new DeferredRebuildQueue(container, () => void this.refresh(true), this.view.pointer);
			this.rebuildQueue.bind(
				(el, cb) => this.view.registerDomEvent(el, "focusout", cb),
				(ms, run) => this.view.every(ms, run)
			);
		}

		this.campaign = campaign;

		if (!campaign) {
			this.clearCards(container);
			this.unreadable.clear();
			renderEmptyStateAction(container, this.view, {
				title: "No campaign yet",
				body: "The lazy way: a pitch, six truths, a front or two — fifteen minutes and you're ready for session zero.",
				ctaText: "Create your campaign",
				onCta: () => this.view.openCampaignCreation(),
			});
			return;
		}

		if (changedPaths === undefined || campaignChanged) {
			this.confirmingDelete = null;
			void this.refresh();
			return;
		}

		const path = campaign.path;
		if (!changedPaths.has(path)) return; // an unrelated note changed — nothing here reads it.

		if (isSelfWrite(path)) {
			// Our own write: every commit path below already rebuilds itself
			// (preserveFocus-wrapped) right after the write settles — this
			// notification is just a late echo of that same change.
			void this.sections
				.isCurrent(path, (text) => systemIn(text) === this.system)
				.then((current) => {
					if (!current) this.rebuildQueue?.request();
				});
			return;
		}

		// A genuinely external edit to the open campaign note — defer while the
		// GM is mid-edit (same acceptance criterion as the prep board), rebuild
		// immediately otherwise.
		this.rebuildQueue?.request();
	}

	/** Redraw the sub-tab from the note, preserving whichever editor has
	 * focus. The one way anything here gets redrawn: whatever has been typed is
	 * saved before the note is read back, so an editor can't be reseeded with
	 * older text (which its next keystroke would then save).
	 * `whenIdle`: for an edit from elsewhere, which can put another front where
	 * the GM is typing. */
	private async refresh(whenIdle = false): Promise<void> {
		const campaign = this.campaign;
		const container = this.containerEl;
		if (!campaign || !container) return;

		// Only another try to read it: leave the saves that failed alone, or each
		// try would fail with a notice of its own.
		const isRetry = this.unreadable.is(campaign.path);
		if (!isRetry) {
			this.unreadable.clear();
			this.retryFailed(campaign);
			if (this.drawnPath !== campaign.path) {
				this.clearCards(container);
				renderOpening(container);
			}
		}
		let body: string;
		try {
			do {
				body = await this.pending.readSettled(() => readCampaignBody(this.view.app, campaign.path));
			} while ((await this.view.pointer.settle()) || this.pending.busy);
		} catch (error) {
			this.handleUnreadable(container, campaign, error);
			return;
		}
		if (this.campaign?.path !== campaign.path) return; // switched again while awaiting
		if (isRetry) {
			this.unreadable.clear();
			return this.refresh(whenIdle);
		}
		if (whenIdle && this.drawnPath === campaign.path && isEditingWithin(container)) {
			this.rebuildQueue?.requestLater();
			return;
		}
		// Text that couldn't be saved exists only in its field: keep the cards.
		if ([...this.failedFieldSaves.keys()].some((input) => input.isConnected)) return;

		this.drawnPath = campaign.path;
		this.bodyText = this.sections.draw(campaign.path, body);
		this.system = systemIn(body);
		const fronts = parseFronts(sectionContent(body, FRONTS_HEADING));
		this.followQuestion(fronts);
		this.fronts = fronts;
		preserveFocus(container, () => this.fullRebuild(container, campaign));
	}

	/** Keep "Remove this front?" on its front, wherever that is in the note now.
	 * Two fronts can have one name ("New front"): if anything has changed about
	 * those, there is no telling which was meant, and the question goes. */
	private followQuestion(fronts: readonly Front[]): void {
		const asked = this.confirmingDelete;
		if (!asked) return;
		const { index, name } = asked.ref;
		const before = this.frontCards.map(({ ref }) => ref.name);
		const now = fronts.map((front) => front.name);
		const isUnique = (names: readonly string[]): boolean => names.filter((other) => other === name).length === 1;
		let at = -1;
		if (isUnique(before) && isUnique(now)) at = now.indexOf(name);
		else if (before.join("\n") === now.join("\n") && (asked.text ?? JSON.stringify(fronts[index])) === JSON.stringify(fronts[index])) at = index;
		this.confirmingDelete = at < 0 ? null : { ref: { index: at, name }, text: JSON.stringify(fronts[at]) };
	}

	/** Another campaign was picked. The fields of the one before go at once, not
	 * when the note has been read: what is typed in them is saved in that one. */
	private clearCards(container: HTMLElement): void {
		const focusWasInside = container.contains(container.doc.activeElement);
		this.disposeTransient();
		container.empty();
		this.drawnPath = null;
		if (focusWasInside) focusRegion(container);
	}

	private handleUnreadable(container: HTMLElement, campaign: CampaignModel, error: unknown): void {
		if (this.campaign?.path !== campaign.path) return;
		this.rebuildQueue?.requestLater();
		if (this.unreadable.is(campaign.path)) return;
		this.unreadable.report(campaign.path, "the campaign's note", error);
		if (this.drawnPath === campaign.path) return;
		container.empty();
		renderEmptyState(container, "The campaign's note can't be read right now.");
	}

	private fullRebuild(container: HTMLElement, campaign: CampaignModel): void {
		this.disposeTransient();
		container.empty();
		this.fields = [];

		const shell = container.createDiv({ cls: "strong-start-foundation-shell" });
		renderHint(
			shell,
			this.view,
			this.view.plugin,
			"foundation",
			"Pitch, truths, and fronts live in the campaign note itself — edit them here or there, same text."
		);
		this.renderPitchCard(shell, campaign);
		this.renderTruthsCard(shell, campaign);
		this.renderFrontsCard(shell, campaign);
		this.renderHouseRulesCard(shell, campaign);
		this.renderDetailsCard(shell, campaign);
		this.putBackFailed(campaign);
	}

	private disposeTransient(): void {
		this.pending.release();
	}

	/** Generic pass-through kept as an actual generic function (see
	 * `prep-panel.ts`'s identical comment): an inline arrow bound with
	 * `.bind()`/assigned contextually to `RegisterDomEvent` widens the event
	 * name type and needs a cast — this doesn't. */
	private registerDomEvent: RegisterDomEvent = <K extends keyof HTMLElementEventMap>(
		el: HTMLElement,
		type: K,
		cb: (evt: HTMLElementEventMap[K]) => void
	): void => {
		this.view.registerDomEvent(el, type, cb);
	};

	// ---- Pitch card ---------------------------------------------------------

	private renderPitchCard(shell: HTMLElement, campaign: CampaignModel): void {
		const card = shell.createDiv({ cls: "strong-start-card strong-start-foundation-pitch-card" });
		const header = card.createDiv({ cls: "strong-start-foundation-card-header" });
		header.createEl("h3", { text: "Campaign pitch" });

		const pitch = sectionContent(this.bodyText, PITCH_HEADING);

		if (this.editingPitch) {
			const textarea = card.createEl("textarea", {
				cls: "strong-start-strong-start-textarea",
				attr: { rows: "3", "data-key": "foundation-pitch-textarea" },
			});
			textarea.value = pitch;

			const debouncedWrite = debounce(() => void this.writeSection(campaign, PITCH_HEADING, textarea.value), 800, true);
			this.pending.add(debouncedWrite);
			this.view.registerDomEvent(textarea, "input", () => debouncedWrite());
			this.view.registerDomEvent(textarea, "blur", () => debouncedWrite.run());

			renderInspireControl({
				container: card.createDiv(),
				tableIds: [PITCH_TABLE_ID],
				getTable: (id) => this.view.plugin.tables?.get(id),
				rollTable: (id) => this.rollTable(id),
				registerDomEvent: this.registerDomEvent,
				buttonText: "Need a spark?",
				onInsert: (text) => {
					const existing = textarea.value.trim();
					textarea.value = existing.length > 0 ? `${existing} ${text}` : text;
					debouncedWrite.run();
				},
			});

			const doneBtn = card.createEl("button", { cls: "mod-cta", text: "Done" });
			this.view.registerDomEvent(doneBtn, "click", () => {
				this.editingPitch = false;
				void this.refresh();
			});
			return;
		}

		const pencil = header.createEl("button", {
			cls: "strong-start-icon-button",
			attr: { "aria-label": "Edit pitch", type: "button" },
		});
		setIcon(pencil, "pencil");
		this.view.registerDomEvent(pencil, "click", () => {
			this.editingPitch = true;
			void this.refresh();
		});

		if (pitch.length === 0) {
			renderEmptyState(card, "No pitch yet — what's the campaign about in one sentence?");
			renderInspireControl({
				container: card.createDiv(),
				tableIds: [PITCH_TABLE_ID],
				getTable: (id) => this.view.plugin.tables?.get(id),
				rollTable: (id) => this.rollTable(id),
				registerDomEvent: this.registerDomEvent,
				buttonText: "Need a spark?",
				onInsert: (text) => void this.writeSection(campaign, PITCH_HEADING, text).then(() => this.refresh()),
			});
			return;
		}

		const proseEl = card.createDiv({ cls: "strong-start-foundation-pitch-prose" });
		if (this.pitchMdComponent) this.view.removeChild(this.pitchMdComponent);
		const component = this.view.addChild(new Component());
		this.pitchMdComponent = component;
		void renderMarkdown(this.view.app, pitch, proseEl, campaign.path, component);
	}

	// ---- Six truths card -----------------------------------------------------

	private renderTruthsCard(shell: HTMLElement, campaign: CampaignModel): void {
		const card = shell.createDiv({ cls: "strong-start-card" });
		card.createEl("h3", { text: "Six truths" });
		card.createEl("p", {
			cls: "strong-start-hint",
			text: "What makes this world yours? Three is plenty to start.",
		});

		const ctx: SectionEditorCtx = {
			registerDomEvent: this.registerDomEvent,
			registerDebounce: (d) => this.pending.add(d),
			writeSection: (heading, content) => this.writeSection(campaign, heading, content),
			openNote: (path) => this.openNote(path),
			notePath: campaign.path,
		};

		renderListSectionEditor(card, ctx, this.bodyText, {
			stepId: "truths",
			heading: TRUTHS_HEADING,
			placeholder: "A truth about this world…",
			addLabel: "Add truth",
			hint: "",
			dice: {
				tableId: TRUTHS_TABLE_ID,
				sourceLabel: "Six truths inspiration",
				rollTable: (id) => this.rollTable(id),
			},
		});
	}

	// ---- Fronts card -----------------------------------------------------------

	private renderFrontsCard(shell: HTMLElement, campaign: CampaignModel): void {
		const card = shell.createDiv({ cls: "strong-start-card" });
		const header = card.createDiv({ cls: "strong-start-foundation-card-header" });
		header.createEl("h3", { text: "Fronts" });

		renderFrontsHint(card);
		if (this.fronts.length === 0) {
			renderEmptyState(card, "Nothing to fight yet. Optimistic. One good villain beats three vague ones.");
		}

		this.frontCards = [];
		for (let i = 0; i < this.fronts.length; i++) {
			this.renderFrontCard(card, campaign, i);
		}

		const addBtn = card.createEl("button", { text: "Add front" });
		this.view.registerDomEvent(addBtn, "click", () => this.changeFronts(campaign, addFront));
	}

	private renderFrontCard(container: HTMLElement, campaign: CampaignModel, index: number): void {
		const front = this.fronts[index];
		// This card's front, followed through its own renames.
		const ref: FrontRef = { index, name: front.name, goal: front.goal };
		const frontCard = container.createDiv({ cls: "strong-start-front-card" });
		const shown: (typeof this.frontCards)[number] = { ref, el: frontCard };
		this.frontCards.push(shown);
		this.updateCardKeys();

		const nameInput = frontCard.createEl("input", {
			type: "text",
			cls: "strong-start-front-name-input",
			attr: { "data-key": `front-${index}-name`, placeholder: "Front name" },
		});
		nameInput.value = front.name;
		this.bindFrontField(nameInput, campaign, ref, {
			stored: front.name,
			storedAs: storedFrontName,
			edit: (section, _from, to) => renameFront(section, ref, to),
			onSaved: (name) => {
				ref.name = name;
				this.updateCardKeys();
			},
		});

		const goalInput = frontCard.createEl("input", {
			type: "text",
			cls: "strong-start-front-goal-input",
			attr: { "data-key": `front-${index}-goal`, placeholder: "Goal…" },
		});
		goalInput.value = front.goal;
		this.bindFrontField(goalInput, campaign, ref, {
			stored: front.goal,
			storedAs: storedFrontLine,
			edit: (section, from, to) => setFrontLine(section, ref, "goal", from, to),
			// Once it is cleared, the next line of the front's text counts as its goal.
			onSaved: (goal) => (ref.goal = goal || undefined),
		});

		this.renderPortents(frontCard, campaign, ref, front.portents, this.cardKey(index));

		const doomInput = frontCard.createEl("input", {
			type: "text",
			cls: "strong-start-front-doom-input",
			attr: { "data-key": `front-${index}-doom`, placeholder: "Doom — what happens if this front wins?" },
		});
		doomInput.value = front.doom;
		this.bindFrontField(doomInput, campaign, ref, {
			stored: front.doom,
			storedAs: storedFrontLine,
			edit: (section, from, to) => setFrontLine(section, ref, "doom", from, to),
		});

		const actions = frontCard.createDiv({ cls: "strong-start-front-actions" });
		shown.drawActions = () => this.renderDeleteControl(actions, campaign, ref);
		shown.drawActions();
	}

	/** By the front's name, so that after an outside edit the focus isn't on
	 * another front's "Remove front". */
	private cardKey(index: number): string {
		const { name } = this.frontCards[index].ref;
		const nth = this.frontCards.slice(0, index).filter(({ ref }) => ref.name === name).length;
		return `front-card-${nth}-${name}`;
	}

	private updateCardKeys(): void {
		this.frontCards.forEach(({ el }, i) => el.setAttribute("data-key", this.cardKey(i)));
	}

	/** Every existing portent, plus one trailing empty slot to add another —
	 * never truncates a hand-edited front with more than three. Rows come and
	 * go without a redraw: typing in the last one adds the next, and one that
	 * was emptied stays as a free slot, so no field ever moves under the caret
	 * or the pointer. */
	private renderPortents(frontCard: HTMLElement, campaign: CampaignModel, ref: FrontRef, portents: readonly FrontPortent[], cardKey: string): void {
		const portentsEl = frontCard.createDiv({ cls: "strong-start-front-portents" });
		const rows: Array<{ row: HTMLElement; input: HTMLInputElement; field: FrontField }> = [];

		/** Where a row's portent stands in the note: empty slots don't count. */
		const indexOf = (field: FrontField): number =>
			rows.slice(0, rows.findIndex((r) => r.field === field)).filter((r) => r.field.stored.length > 0).length;

		/** Keep each row's focus key what a redraw would give it. A redraw drops
		 * emptied rows, so those have none. */
		const updateKeys = (): void => {
			rows.forEach(({ row, input, field }, i) => {
				// By what it says, for its "Happened".
				const nth = rows.slice(0, i).filter((r) => r.field.stored === field.stored).length;
				row.setAttribute("data-key", `${cardKey}-portent-${nth}-${field.stored}`);
				if (field.stored.length > 0 || i === rows.length - 1) {
					input.setAttribute("data-key", `front-${ref.index}-portent-${indexOf(field)}`);
				} else input.removeAttribute("data-key");
			});
		};

		const addRow = (portent: FrontPortent): void => {
			const row = portentsEl.createDiv({ cls: "strong-start-front-portent-row" });
			const checkbox = row.createEl("button", {
				cls: `strong-start-fronts-pip${portent.done ? " is-done" : ""}`,
				attr: { type: "button", "aria-label": "Happened", "aria-pressed": String(portent.done) },
			});
			const input = row.createEl("input", {
				type: "text",
				cls: "strong-start-front-portent-input",
				attr: { placeholder: "A grim portent…" },
			});
			input.value = portent.text;

			const field: FrontField = {
				stored: portent.text,
				storedAs: (value) => value.trim(),
				edit: (section, from, to) => setFrontPortent(section, ref, indexOf(field), from, to, portent.done),
				onTyped: () => {
					if (rows[rows.length - 1].field !== field || input.value.trim().length === 0) return;
					addRow({ text: "", done: false });
					updateKeys();
				},
				onSaved: updateKeys,
			};
			rows.push({ row, input, field });

			this.view.registerDomEvent(checkbox, "click", () => {
				// An empty slot has nothing to tick yet.
				if (input.value.trim().length === 0) return;
				this.changeFronts(campaign, (section) => togglePortentByText(section, ref, field.stored));
			});
			this.bindFrontField(input, campaign, ref, field);
		};

		for (const portent of portents) addRow(portent);
		addRow({ text: "", done: false });
		updateKeys();
	}

	private renderDeleteControl(actions: HTMLElement, campaign: CampaignModel, ref: FrontRef): void {
		actions.empty();
		if (this.confirmingDelete?.ref.index === ref.index) {
			this.confirmingDelete.ref = ref; // which follows its renames
			actions.createSpan({ cls: "strong-start-hint", text: "Remove this front?" });
			const confirmBtn = actions.createEl("button", { cls: "mod-warning", text: "Confirm remove" });
			this.view.registerDomEvent(confirmBtn, "click", () => {
				this.askToRemove(null);
				this.changeFronts(campaign, (section) => removeFront(section, ref));
			});
			const cancelBtn = actions.createEl("button", { text: "Cancel" });
			this.view.registerDomEvent(cancelBtn, "click", () => this.askToRemove(null));
			return;
		}

		const removeBtn = actions.createEl("button", { text: "Remove front" });
		this.view.registerDomEvent(removeBtn, "click", () => this.askToRemove(ref));
	}

	/** At once, without reading the note first: if that takes long or fails, a
	 * second press on "Confirm remove" would take another front of that name. */
	private askToRemove(ref: FrontRef | null): void {
		this.confirmingDelete = ref && { ref, text: null };
		const container = this.containerEl;
		if (container) preserveFocus(container, () => this.frontCards.forEach(({ drawActions }) => drawActions?.()));
	}

	/** Wire a front-card text input to an idle-debounced + blur-flushed edit of
	 * its own line in `## Fronts`. Never redraws the cards: the input already
	 * shows what was typed. */
	private bindFrontField(input: HTMLInputElement, campaign: CampaignModel, ref: FrontRef, field: FrontField): void {
		const edits = (): string => JSON.stringify([input.className, ref.index, ref.name, field.stored]);
		/** Typed in since the last save that worked. */
		let unsaved = false;
		const save = (): void => {
			commit.cancel();
			if (!unsaved) return;
			this.failedFieldSaves.delete(input);
			unsaved = false;
			const typed = input.value;
			void this.saveFronts(campaign, (section) => field.edit(section, field.stored, typed), () => {
				field.stored = field.storedAs(typed);
				field.onSaved?.(field.stored);
			}).then((saved) => (saved ? this.showSaved(campaign, input) : keepUnsaved()));
		};
		const keepUnsaved = (): void => {
			unsaved = true;
			this.failedFieldSaves.set(input, { path: campaign.path, edits, retry: save });
		};
		const commit = debounce(save, 800, true);
		this.pending.add(commit);
		this.view.registerDomEvent(input, "input", () => {
			unsaved = true;
			field.onTyped?.();
			commit();
		});
		this.view.registerDomEvent(input, "blur", () => {
			// A front always has a name; show the one it is stored under.
			if (input.value.trim().length === 0) input.value = field.storedAs("");
			save();
		});
		const putBack = (typed: string): void => {
			input.value = typed;
			keepUnsaved();
			field.onTyped?.();
		};
		this.fields.push({ input, edits, putBack });
	}

	/** Text that couldn't be saved before another campaign was open goes back in
	 * its field, where the GM can see it and type on. Not if the note has
	 * something else there since: `retryFailed` then saves it next to that. */
	private putBackFailed(campaign: CampaignModel): void {
		for (const [input, failed] of [...this.failedFieldSaves]) {
			if (!isSameNote(this.view.app, failed.path, campaign.path)) continue;
			const field = this.fields.find((shown) => !this.failedFieldSaves.has(shown.input) && shown.edits() === failed.edits());
			if (!field) continue;
			this.failedFieldSaves.delete(input);
			field.putBack(input.value);
		}
	}

	/** Saved after all, from a field that is no longer on screen: the one there
	 * now was drawn without it. */
	private showSaved(campaign: CampaignModel, input: HTMLInputElement): void {
		if (!input.isConnected && this.campaign?.path === campaign.path) this.rebuildQueue?.requestLater();
	}

	/** Apply one edit to `## Fronts` as it is in the note right now. Serialized,
	 * because an edit finds its line by what the previous one left there;
	 * `onSaved` runs before the next one starts. Resolves false when the note
	 * couldn't be written, true otherwise. */
	private saveFronts(campaign: CampaignModel, edit: (section: string) => string | null, onSaved?: () => void): Promise<boolean> {
		const task = async (): Promise<boolean> => {
			let found = true;
			const saved = await tryFileOp(
				() =>
					updateNoteSection(this.view.app, campaign.path, FRONTS_HEADING, (section) => {
						const next = edit(section);
						found = next !== null;
						return next;
					}),
				"Couldn't save that change — check the console for details."
			);
			if (saved === null) return false;
			this.sections.redrawn(campaign.path, FRONTS_HEADING, saved);
			if (!found) {
				new Notice("That front was changed outside this tab, so your last edit to it wasn't saved.");
				this.rebuildQueue?.requestLater(); // to show what the note says
				return true;
			}
			onSaved?.();
			this.retryFailed(campaign);
			return true;
		};
		const write = this.frontsWriteQueue.then(task, task);
		this.frontsWriteQueue = write;
		return this.pending.track(write);
	}

	/** `saveFronts` for the buttons, which redraw straight away. */
	private changeFronts(campaign: CampaignModel, edit: (section: string) => string | null): void {
		// Fields first: an edit still waiting refers to the cards as drawn.
		this.pending.flush();
		void this.saveFronts(campaign, edit).then(() => this.refresh());
	}

	// ---- Shared helpers ---------------------------------------------------

	// ---- House rules card (M17) ---------------------------------------------

	/** Clone of the pitch card bound to `## House rules` — the last campaign
	 * body section without an in-plugin editor. No inspire control (there's no
	 * house-rules table to roll on). */
	private renderHouseRulesCard(shell: HTMLElement, campaign: CampaignModel): void {
		const card = shell.createDiv({ cls: "strong-start-card strong-start-foundation-pitch-card" });
		const header = card.createDiv({ cls: "strong-start-foundation-card-header" });
		header.createEl("h3", { text: "House rules" });

		const rules = sectionContent(this.bodyText, HOUSE_RULES_HEADING);

		if (this.editingHouseRules) {
			const textarea = card.createEl("textarea", {
				cls: "strong-start-strong-start-textarea",
				attr: { rows: "4", "data-key": "foundation-house-rules-textarea" },
			});
			textarea.value = rules;

			const debouncedWrite = debounce(
				() => void this.writeSection(campaign, HOUSE_RULES_HEADING, textarea.value),
				800,
				true
			);
			this.pending.add(debouncedWrite);
			this.view.registerDomEvent(textarea, "input", () => debouncedWrite());
			this.view.registerDomEvent(textarea, "blur", () => debouncedWrite.run());

			const doneBtn = card.createEl("button", { cls: "mod-cta", text: "Done" });
			this.view.registerDomEvent(doneBtn, "click", () => {
				this.editingHouseRules = false;
				void this.refresh();
			});
			return;
		}

		const pencil = header.createEl("button", {
			cls: "strong-start-icon-button",
			attr: { "aria-label": "Edit house rules", type: "button" },
		});
		setIcon(pencil, "pencil");
		this.view.registerDomEvent(pencil, "click", () => {
			this.editingHouseRules = true;
			void this.refresh();
		});

		if (rules.length === 0) {
			renderEmptyState(card, "No house rules yet — the fewer, the lazier.");
			return;
		}

		const proseEl = card.createDiv({ cls: "strong-start-foundation-pitch-prose" });
		if (this.houseRulesMdComponent) this.view.removeChild(this.houseRulesMdComponent);
		const component = this.view.addChild(new Component());
		this.houseRulesMdComponent = component;
		void renderMarkdown(this.view.app, rules, proseEl, campaign.path, component);
	}

	// ---- Campaign details card (M17: the `system` fm field) -------------------

	private renderDetailsCard(shell: HTMLElement, campaign: CampaignModel): void {
		const card = shell.createDiv({ cls: "strong-start-card" });
		card.createEl("h3", { text: "Campaign details" });
		card.createEl("p", {
			cls: "strong-start-hint",
			text: "System is a free label, advisory only — the settings toggles decide which 5e features show.",
		});

		const row = card.createDiv({ cls: "strong-start-foundation-system-row" });
		row.createSpan({ text: "System" });
		const input = row.createEl("input", {
			type: "text",
			attr: { placeholder: "5e", "data-key": "foundation-system-input" },
		});
		input.value = this.system;

		const edits = (): string => "system";
		const save = (): void => {
			this.failedFieldSaves.delete(input);
			void this.pending.track(this.writeSystem(campaign, input.value)).then((saved) => {
				if (!saved) return keepUnsaved();
				this.showSaved(campaign, input);
				this.retryFailed(campaign);
			});
		};
		const keepUnsaved = (): void => {
			this.failedFieldSaves.set(input, { path: campaign.path, edits, retry: save });
		};
		const debouncedWrite = debounce(save, 800, true);
		this.pending.add(debouncedWrite);
		this.view.registerDomEvent(input, "input", () => debouncedWrite());
		this.view.registerDomEvent(input, "blur", () => debouncedWrite.run());
		const putBack = (typed: string): void => {
			input.value = typed;
			keepUnsaved();
		};
		this.fields.push({ input, edits, putBack });
	}

	/** Blanking the field removes the key ("cleared = deleted"). Self-write
	 * marked so this panel's own echo takes the soft path instead of yanking the
	 * input mid-type. */
	private async writeSystem(campaign: CampaignModel, value: string): Promise<boolean> {
		const system = value.trim();
		const done = beginSelfWrite(currentPath(this.view.app, campaign.path));
		try {
			const saved = await tryFileOp(
				() =>
					patchLazyFrontmatter(this.view.app, campaign.path, CAMPAIGN_CODEC, (fm) => ({
						...fm,
						system: system.length > 0 ? system : undefined,
					})),
				"Couldn't save the system — check the console for details."
			);
			if (saved !== null) this.system = system;
			return saved !== null;
		} finally {
			done();
		}
	}

	private rollTable(id: string): RollResult | null {
		const registry = this.view.plugin.tables;
		return registry ? rollTable(id, registry, this.view.plugin.rng) : null;
	}

	private async writeSection(campaign: CampaignModel, heading: string, content: string): Promise<void> {
		const saved = await this.sections.save(campaign.path, heading, content);
		if (saved !== null) this.retryFailed(campaign);
	}

	/** Save again what the note couldn't take before: on a redraw, and as soon
	 * as another edit shows that it can be written again. */
	private retryFailed(campaign: CampaignModel): void {
		for (const { path, retry } of [...this.failedFieldSaves.values()]) {
			if (isSameNote(this.view.app, path, campaign.path)) retry();
		}
		this.sections.retry(campaign.path);
	}

	private async openNote(path: string): Promise<void> {
		const file = this.view.app.vault.getFileByPath(path);
		if (!file) return;
		const leaf = this.view.app.workspace.getLeaf(true);
		await leaf.openFile(file);
	}
}

function systemIn(text: string): string {
	return CAMPAIGN_CODEC.read(lazyFromText(text))?.system ?? "";
}
