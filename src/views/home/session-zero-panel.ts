import { Component, debounce, Notice, setIcon, type App, type TFile } from "obsidian";
import { renderMarkdown } from "../../lib/rendered-text";
import { renderAddButton, renderCollapsibleSection, renderEmptyState, renderEmptyStateAction, renderOpening, SectionState } from "../panel-kit";
import type { RegisterDomEvent } from "../roll-chip";
import { PendingWrites } from "../../lib/pending-writes";
import { SectionSaver } from "../../lib/section-saver";
import { sectionContent, withSection } from "../../lib/sections";
import { readCampaignBody } from "../../campaigns/campaign-files";
import { DeferredRebuildQueue, Drafts, focusRegion, handBack, preserveFocus } from "../../lib/focus-preserve";
import { isSelfWrite } from "../../lib/self-write";
import { tryFileOp } from "../../lib/notify";
import { UnreadableNote } from "../../lib/unreadable-note";
import { FormModal } from "../../lib/form-modal";
import { textField } from "../../lib/form-fields";
import {
	ensureSessionZeroNote,
	findSessionZeroNote,
	patchSessionZero,
	readSessionZeroBody,
	sessionZeroFrom,
	sessionZeroPath,
} from "../../checklist/session-zero-files";
import { addZeroItem, removeZeroItem, setZeroDone, type SessionZeroFm } from "../../checklist/session-zero-schema";
import { createPcNote } from "../../roster/entity-files";
import { featureEnabled } from "../../features";
import {
	checklistItemsInGroup,
	SAFETY_ANONYMOUS_REMINDER,
	SAFETY_LINES_VEILS_COPY,
	SAFETY_PAUSE_COPY,
	SAFETY_SENSITIVE_TOPICS_COPY,
	SESSION_ZERO_CHECKLIST,
	type SessionZeroGroup,
} from "../../content/session-zero";
import type { CampaignModel } from "../../campaigns/types";
import type { PcModel } from "../../roster/types";
import type { CampaignStore } from "../../campaigns/campaign-store";
import type { LazyCampaignView } from "../lazy-view";

const PITCH_HEADING = "Campaign pitch";

function emptyFm(campaign: CampaignModel): SessionZeroFm {
	return { campaign: `[[${campaign.name}]]`, done: [], lines: [], veils: [] };
}

/**
 * The Home / Session zero sub-tab (docs/plan.md M9): four collapsible
 * sections (Pitch & expectations / Safety tools / Characters / Logistics)
 * over the campaign's `Session zero.md` note. Mounted by `home-panel.ts` into
 * a container it owns and reuses across re-renders — same shape as
 * `FoundationPanel`: focus-preserving rebuilds + a self-write soft path for
 * the chip inputs (lines/veils), since those are the only editable fields
 * here (checklist rows and "Add character" are one-shot actions, not
 * continuously-typed fields).
 *
 * The session-zero note is created lazily — visiting this tab never writes
 * to the vault by itself; the note is created (`ensureSessionZeroNote`) the
 * first time the GM actually checks an item or adds a line/veil.
 */
export class SessionZeroPanel {
	private containerEl: HTMLElement | null = null;
	private campaign: CampaignModel | null = null;
	private zeroPath: string | null = null;
	private fm: SessionZeroFm | null = null;
	private pitchBody = "";
	/** The session-zero note's own content (M17: `## Expectations` /
	 * `## Logistics` editors) — empty until the note exists. */
	private zeroBody = "";
	/** The path `zeroBody` was read from, or where the note will be created.
	 * Editors save there: the note can turn up elsewhere before the redraw. */
	private zeroBodyPath: string | null = null;
	private roster: PcModel[] = [];
	private editingExpectations = false;
	private editingLogistics = false;

	private readonly sectionState = new SectionState();
	private pitchMdComponent: Component | null = null;
	private mdComponents: Component[] = [];
	private readonly pending = new PendingWrites();
	private readonly sections: SectionSaver;
	private readonly drafts = new Drafts();
	/** The campaign on screen. Not `campaign` until its notes have been read. */
	private drawnPath: string | null = null;
	private readonly unreadable = new UnreadableNote();
	/** Checklist and chip saves on their way: until they land, `fm` is ahead of
	 * the note. */
	private zeroSaves = 0;
	/** Notes being created, by campaign path, so that two quick first edits
	 * don't both try to create one. */
	private readonly creating = new Map<string, Promise<TFile>>();
	private rebuildQueue: DeferredRebuildQueue | null = null;

	constructor(private readonly view: LazyCampaignView) {
		this.sections = new SectionSaver(view.app, this.pending);
		const { vault } = view.app;
		view.registerEvent(vault.on("rename", (file, from) => this.drafts.noteMoved(this.containerEl, from, file.path)));
		view.registerEvent(vault.on("delete", (file) => this.drafts.noteMoved(this.containerEl, file.path, null)));
	}

	render(container: HTMLElement, changedPaths?: ReadonlySet<string>): void {
		const plugin = this.view.plugin;
		const campaign = plugin.activeCampaign();
		const campaignChanged = !this.campaign || this.campaign.path !== campaign?.path;

		if (container !== this.containerEl) {
			this.containerEl = container;
			this.drawnPath = null;
			this.rebuildQueue = new DeferredRebuildQueue(container, () => void this.doFullRebuildNow(), this.view.pointer);
			this.rebuildQueue.bind(
				(el, cb) => this.view.registerDomEvent(el, "focusout", cb),
				(ms, run) => this.view.every(ms, run)
			);
		}

		this.campaign = campaign;
		if (campaignChanged) {
			this.zeroPath = null;
			this.fm = null;
		}

		// Defensive fallback — `home-panel.ts` hides the sub-tab button
		// entirely when the feature is off; this only matters if something
		// (a persisted `ui.lastMode`, a stray command) still routes here.
		if (!featureEnabled(plugin.settings, "session-zero")) {
			this.clear(container);
			this.unreadable.clear();
			renderEmptyState(container, "Session zero is turned off in settings.");
			return;
		}

		if (!campaign) {
			this.clear(container);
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
			void this.doFullRebuildNow();
			return;
		}

		if (this.zeroPath && changedPaths.has(this.zeroPath) && isSelfWrite(this.zeroPath)) {
			// Our own save, which every commit path below already shows.
			const lists = (fm: SessionZeroFm): string => JSON.stringify([fm.done, fm.lines, fm.veils]);
			void this.sections
				.isCurrent(this.zeroPath, (text) => lists(sessionZeroFrom(text, campaign)) === lists(this.currentFm(campaign)))
				.then((current) => {
					if (!current) this.rebuildQueue?.request();
				});
			return;
		}

		this.rebuildQueue?.request();
	}

	private async doFullRebuildNow(): Promise<void> {
		const campaign = this.campaign;
		const plugin = this.view.plugin;
		const store = plugin.store;
		if (!campaign) return;

		this.zeroPath = (store && findSessionZeroNote(this.view.app, campaign, store))?.path ?? null;
		this.roster = store?.pcsOf(campaign.path) ?? [];

		await this.refreshBodies(campaign);
	}

	/** Redraw from the notes' text, with whatever has been typed saved first —
	 * an editor reseeded with older text would save that over it. */
	private async refreshBodies(campaign: CampaignModel): Promise<void> {
		const store = this.view.plugin.store;
		const container = this.containerEl;
		if (!store || !container) return;
		const zeroPath = sessionZeroPath(this.view.app, campaign, store);
		// Only another try to read them: leave the saves that failed alone, or
		// each try would fail with a notice of its own.
		const isRetry = this.unreadable.is(campaign.path);
		if (!isRetry) {
			this.unreadable.clear();
			if (this.drawnPath !== campaign.path) {
				this.clear(container);
				renderOpening(container);
			}
			this.sections.retry();
		}
		let zeroBody = "";
		try {
			do {
				await this.pending.readSettled(async () => {
					const pitchBody = await readCampaignBody(this.view.app, campaign.path);
					zeroBody = await readSessionZeroBody(this.view.app, zeroPath);
					if (this.campaign?.path === campaign.path) this.pitchBody = pitchBody;
				});
			} while ((await this.view.pointer.settle()) || this.pending.busy);
		} catch (error) {
			this.handleUnreadable(container, campaign, error);
			return;
		}
		if (this.campaign?.path !== campaign.path) return; // switched again mid-await
		if (isRetry) {
			this.unreadable.clear();
			return this.refreshBodies(campaign);
		}
		this.drawnPath = campaign.path;
		this.zeroBody = this.sections.draw(zeroPath, zeroBody);
		this.zeroBodyPath = zeroPath;
		this.fm = sessionZeroFrom(zeroBody, campaign);
		this.rebuild();
	}

	/** Another campaign was picked, or there is none. The fields of the one before
	 * go at once, not when the notes have been read. */
	private clear(container: HTMLElement): void {
		const focusWasInside = container.contains(container.doc.activeElement);
		this.drafts.keep(container);
		this.disposeTransient();
		container.empty();
		this.drawnPath = null;
		if (focusWasInside) focusRegion(container);
	}

	private handleUnreadable(container: HTMLElement, campaign: CampaignModel, error: unknown): void {
		if (this.campaign?.path !== campaign.path) return;
		this.rebuildQueue?.requestLater();
		if (this.unreadable.is(campaign.path)) return;
		this.unreadable.report(campaign.path, "the campaign's notes", error);
		if (this.drawnPath === campaign.path) return;
		container.empty();
		renderEmptyState(container, "The campaign's notes can't be read right now.");
	}

	private rebuild(): void {
		const container = this.containerEl;
		const campaign = this.campaign;
		// Without its notes there is nothing to show yet; a redraw is on its way.
		if (!container || !campaign || this.drawnPath !== campaign.path) return;
		preserveFocus(container, () => this.fullRebuild(container, campaign));
	}

	private fullRebuild(container: HTMLElement, campaign: CampaignModel): void {
		this.disposeTransient();
		container.empty();

		const fm = this.fm ?? emptyFm(campaign);
		const shell = container.createDiv({ cls: "strong-start-session-zero-shell" });

		const total = SESSION_ZERO_CHECKLIST.length;
		const done = fm.done.filter((id) => SESSION_ZERO_CHECKLIST.some((item) => item.id === id)).length;
		shell.createDiv({ cls: "strong-start-session-zero-progress", text: `${done} of ${total} done` });

		this.renderPitchSection(shell, campaign, fm);
		this.renderSafetySection(shell, campaign, fm);
		this.renderCharactersSection(shell, campaign, fm);
		this.renderLogisticsSection(shell, campaign, fm);
		this.drafts.putBack(container);
	}

	private disposeTransient(): void {
		if (this.pitchMdComponent) {
			this.view.removeChild(this.pitchMdComponent);
			this.pitchMdComponent = null;
		}
		for (const component of this.mdComponents) this.view.removeChild(component);
		this.mdComponents = [];
		this.pending.release();
	}

	// ---- Pitch & expectations -------------------------------------------------

	private renderPitchSection(shell: HTMLElement, campaign: CampaignModel, fm: SessionZeroFm): void {
		renderCollapsibleSection(shell, this.view, this.sectionState, "pitch", "Pitch & expectations", (body) => {
			const pitch = sectionContent(this.pitchBody, PITCH_HEADING);
			const pitchEl = body.createDiv({ cls: "strong-start-session-zero-pitch-prose" });
			if (pitch.length === 0) {
				renderEmptyState(pitchEl, "No pitch yet.");
			} else {
				const component = this.view.addChild(new Component());
				this.pitchMdComponent = component;
				void renderMarkdown(this.view.app, pitch, pitchEl, campaign.path, component);
			}

			const link = body.createEl("a", {
				cls: "strong-start-session-zero-link",
				text: "Edit on the foundation tab →",
				attr: { href: "#" },
			});
			this.view.registerDomEvent(link, "click", (evt) => {
				evt.preventDefault();
				this.view.setMode("home", "foundation");
			});

			// M17: the note's own `## Expectations` prose, editable in place.
			body.createEl("h4", { text: "Expectations" });
			this.renderZeroSectionEditor(body, campaign, {
				heading: "Expectations",
				emptyText: "Nothing yet — cadence, tone, table style.",
				isEditing: () => this.editingExpectations,
				setEditing: (value) => {
					this.editingExpectations = value;
				},
			});

			this.renderChecklistGroup(body, campaign, fm, "pitch");
		});
	}

	// ---- Session-zero body section editor (M17) -----------------------------

	/** Markdown render + pencil → debounced textarea over one of the zero
	 * note's managed sections — the foundation pitch-card pattern, with one
	 * extra wrinkle: the note may not exist yet (`ensureSessionZeroNote` runs
	 * on the first write, same lazily-created policy as the fm commits). */
	private renderZeroSectionEditor(
		body: HTMLElement,
		campaign: CampaignModel,
		options: {
			heading: string;
			emptyText: string;
			isEditing: () => boolean;
			setEditing: (value: boolean) => void;
		}
	): void {
		const content = sectionContent(this.zeroBody, options.heading);
		const mount = body.createDiv({ cls: "strong-start-session-zero-section" });

		if (options.isEditing()) {
			const textarea = mount.createEl("textarea", {
				cls: "strong-start-strong-start-textarea",
				attr: { rows: "3", "data-key": `session-zero-${options.heading.toLowerCase()}-textarea` },
			});
			textarea.value = content;

			// The note this text belongs to, whatever is on screen by the time
			// it is saved.
			const path = this.zeroBodyPath;
			const debouncedWrite = debounce(() => this.writeZeroSection(campaign, path, options.heading, textarea.value), 800, true);
			this.pending.add(debouncedWrite);
			this.view.registerDomEvent(textarea, "input", () => debouncedWrite());
			this.view.registerDomEvent(textarea, "blur", () => debouncedWrite.run());

			const doneBtn = mount.createEl("button", { cls: "mod-cta", text: "Done" });
			this.view.registerDomEvent(doneBtn, "click", () => {
				options.setEditing(false);
				void this.refreshBodies(campaign);
			});
			return;
		}

		const pencil = mount.createEl("button", {
			cls: "strong-start-icon-button",
			attr: { "aria-label": `Edit ${options.heading.toLowerCase()}`, type: "button" },
		});
		setIcon(pencil, "pencil");
		this.view.registerDomEvent(pencil, "click", () => {
			options.setEditing(true);
			this.rebuild();
		});

		if (content.length === 0) {
			renderEmptyState(mount, options.emptyText);
			return;
		}
		const proseEl = mount.createDiv({ cls: "strong-start-session-zero-section-prose" });
		const component = this.view.addChild(new Component());
		this.mdComponents.push(component);
		void renderMarkdown(this.view.app, content, proseEl, this.zeroPath ?? campaign.path, component);
	}

	/** Ensure-then-write for a zero-note body section. The cached body changes
	 * first, and synchronously: ticking a checklist item redraws every editor
	 * from it without waiting for the write. */
	private writeZeroSection(campaign: CampaignModel, path: string | null, heading: string, content: string): void {
		const store = this.view.plugin.store;
		if (!store || path === null) return;
		if (this.campaign?.path === campaign.path) this.zeroBody = withSection(this.zeroBody, heading, content);
		void this.sections.save(path, heading, content, () => this.ensureZeroNote(campaign, store));
	}

	// ---- Safety tools -----------------------------------------------------

	private renderSafetySection(shell: HTMLElement, campaign: CampaignModel, fm: SessionZeroFm): void {
		renderCollapsibleSection(shell, this.view, this.sectionState, "safety", "Safety tools", (body) => {
			this.renderChecklistGroup(body, campaign, fm, "safety");

			const copyEl = body.createDiv({ cls: "strong-start-session-zero-safety-copy" });
			copyEl.createEl("h4", { text: "Sensitive topics" });
			copyEl.createEl("p", { text: SAFETY_SENSITIVE_TOPICS_COPY });
			copyEl.createEl("h4", { text: "Lines & veils" });
			copyEl.createEl("p", { text: SAFETY_LINES_VEILS_COPY });
			copyEl.createEl("h4", { text: "Pause for a second" });
			copyEl.createEl("p", { text: SAFETY_PAUSE_COPY });

			body.createEl("h4", { text: "Hard lines" });
			this.renderChipList(body, campaign, "line", fm.lines);

			body.createEl("h4", { text: "Veils" });
			this.renderChipList(body, campaign, "veil", fm.veils);

			body.createEl("p", { cls: "strong-start-hint", text: SAFETY_ANONYMOUS_REMINDER });
		});
	}

	// ---- Characters -----------------------------------------------------

	private renderCharactersSection(shell: HTMLElement, campaign: CampaignModel, fm: SessionZeroFm): void {
		renderCollapsibleSection(shell, this.view, this.sectionState, "characters", "Characters", (body) => {
			this.renderChecklistGroup(body, campaign, fm, "characters");

			body.createEl("h4", { text: "The party" });
			if (this.roster.length === 0) {
				renderEmptyState(body, "No characters yet.");
			} else {
				const list = body.createEl("ul", { cls: "strong-start-roster-list" });
				for (const pc of this.roster) {
					const suffix = pc.player ? ` — ${pc.player}` : "";
					const item = list.createEl("li");
					const link = item.createEl("a", {
						cls: "strong-start-session-zero-link",
						text: `${pc.name}${suffix}`,
						attr: { href: "#" },
					});
					this.view.registerDomEvent(link, "click", (evt) => {
						evt.preventDefault();
						void this.openNote(pc.path);
					});
				}
			}

			const addBtn = body.createEl("button", { text: "Add character" });
			this.view.registerDomEvent(addBtn, "click", () => {
				new AddCharacterModal(this.view.app, campaign, () => void this.doFullRebuildNow()).open();
			});
		});
	}

	// ---- Logistics -----------------------------------------------------

	private renderLogisticsSection(shell: HTMLElement, campaign: CampaignModel, fm: SessionZeroFm): void {
		renderCollapsibleSection(shell, this.view, this.sectionState, "logistics", "Logistics", (body) => {
			this.renderChecklistGroup(body, campaign, fm, "logistics");

			// M17: the note's own `## Logistics` prose, editable in place —
			// "Open note" stays as the secondary escape hatch.
			this.renderZeroSectionEditor(body, campaign, {
				heading: "Logistics",
				emptyText: "Nothing yet — schedule, place, snacks rotation.",
				isEditing: () => this.editingLogistics,
				setEditing: (value) => {
					this.editingLogistics = value;
				},
			});

			const openBtn = body.createEl("button", { text: "Open note" });
			this.view.registerDomEvent(openBtn, "click", () => void this.openZeroNote(campaign));
		});
	}

	// ---- Checklist rows -----------------------------------------------------

	private renderChecklistGroup(container: HTMLElement, campaign: CampaignModel, fm: SessionZeroFm, group: SessionZeroGroup): void {
		const list = container.createDiv({ cls: "strong-start-session-zero-items" });
		for (const item of checklistItemsInGroup(group)) {
			const isDone = fm.done.includes(item.id);
			const row = list.createDiv({ cls: `strong-start-session-zero-item${isDone ? " is-done" : ""}` });
			const checkbox = row.createEl("button", {
				cls: `strong-start-session-zero-check${isDone ? " is-done" : ""}`,
				attr: {
					type: "button",
					"aria-pressed": isDone ? "true" : "false",
					"aria-label": item.label,
					"data-key": `zero-item-${item.id}`,
				},
			});
			setIcon(checkbox, isDone ? "check-circle" : "circle");

			const textEl = row.createDiv({ cls: "strong-start-session-zero-item-text" });
			textEl.createDiv({ cls: "strong-start-session-zero-item-label", text: item.label });
			textEl.createDiv({ cls: "strong-start-session-zero-item-detail", text: item.detail });

			this.view.registerDomEvent(row, "click", () => void this.toggleDone(campaign, item.id));
		}
	}

	private async toggleDone(campaign: CampaignModel, id: string): Promise<void> {
		const done = !this.currentFm(campaign).done.includes(id);
		await this.commitZero(campaign, (fm) => setZeroDone(fm, id, done));
	}

	// ---- Chip list (lines/veils) ---------------------------------------------

	private renderChipList(
		container: HTMLElement,
		campaign: CampaignModel,
		kind: "line" | "veil",
		items: readonly string[]
	): void {
		const list = kind === "line" ? "lines" : "veils";
		const chipRow = container.createDiv({ cls: "strong-start-chip-row" });
		if (items.length === 0) {
			chipRow.createSpan({ cls: "strong-start-empty-state", text: "None yet." });
		}
		for (const text of items) {
			const chip = chipRow.createDiv({
				cls: "strong-start-chip",
				attr: { "data-key": `session-zero-${kind}-chip-${text}` },
			});
			chip.createSpan({ cls: "strong-start-chip-label", text });
			const removeBtn = chip.createEl("button", {
				cls: "strong-start-icon-button",
				attr: { "aria-label": `Remove ${text}`, type: "button" },
			});
			setIcon(removeBtn, "x");
			this.view.registerDomEvent(removeBtn, "click", () => void this.commitZero(campaign, (fm) => removeZeroItem(fm, list, text)));
		}

		const inputKey = `session-zero-${kind}-add`;
		const inputRow = container.createDiv({ cls: "strong-start-add-row" });
		const input = inputRow.createEl("input", {
			type: "text",
			cls: "strong-start-chip-input",
			attr: {
				placeholder: kind === "line" ? "Add a hard line…" : "Add a veil…",
				"data-key": inputKey,
				"data-draft": campaign.path,
			},
		});
		this.view.registerDomEvent(input, "keydown", (evt) => {
			if (evt.isComposing) return; // Enter confirming an IME candidate must not commit
			if (evt.key !== "Enter") return;
			evt.preventDefault();
			addTyped();
		});
		renderAddButton(inputRow, {
			text: "Add",
			label: kind === "line" ? "Add hard line" : "Add veil",
			key: `${inputKey}-button`,
			registerDomEvent: this.registerDomEvent,
			onClick: () => {
				addTyped();
				currentField()?.focus();
			},
		});

		// The panel can have been redrawn since.
		const currentField = (): HTMLInputElement | null | undefined =>
			this.drawnPath === campaign.path ? this.containerEl?.querySelector<HTMLInputElement>(`[data-key="${inputKey}"]`) : null;
		const addTyped = (): void => {
			const value = input.value.trim();
			if (value.length === 0) return;
			// Before the redraw, which brings back whatever is in the field.
			input.value = "";
			void this.commitZero(campaign, (fm) => addZeroItem(fm, list, value)).then((saved) => {
				if (saved) return;
				const field = currentField();
				if (field) handBack(field, value);
				else this.drafts.handBack(inputKey, campaign.path, value);
			});
		};
	}

	// ---- Shared helpers ---------------------------------------------------

	/** A generic function, so that it fits `RegisterDomEvent` without a cast. */
	private registerDomEvent: RegisterDomEvent = <K extends keyof HTMLElementEventMap>(
		el: HTMLElement,
		type: K,
		cb: (evt: HTMLElementEventMap[K]) => void
	): void => {
		this.view.registerDomEvent(el, type, cb);
	};

	private currentFm(campaign: CampaignModel): SessionZeroFm {
		return this.fm ?? emptyFm(campaign);
	}

	private ensureZeroNote(campaign: CampaignModel, store: CampaignStore): Promise<TFile> {
		const underWay = this.creating.get(campaign.path);
		if (underWay) return underWay;
		const note = ensureSessionZeroNote(this.view.app, campaign, store).finally(() => this.creating.delete(campaign.path));
		this.creating.set(campaign.path, note);
		return note;
	}

	/** Show one edit at once, then apply it to the note as it is on disk, which
	 * can hold a line or veil from another device that this panel hasn't seen.
	 * Creates the note if this is the first edit. Resolves false if it couldn't
	 * be saved. */
	private async commitZero(campaign: CampaignModel, change: (fm: SessionZeroFm) => SessionZeroFm): Promise<boolean> {
		const store = this.view.plugin.store;
		if (!store || this.campaign?.path !== campaign.path) return false;
		this.fm = change(this.currentFm(campaign));
		this.rebuild();

		this.zeroSaves++;
		const saved = await this.pending.track(
			tryFileOp(async () => {
				const file = await this.ensureZeroNote(campaign, store);
				return patchSessionZero(this.view.app, file.path, campaign, store, change);
			}, "Couldn't save that change — check the console for details.")
		);
		this.zeroSaves--;
		if (saved !== null) this.sections.retry(sessionZeroPath(this.view.app, campaign, store));

		// Several quick edits: the last one to land knows what the note says.
		if (this.zeroSaves > 0 || this.campaign?.path !== campaign.path) return saved !== null;
		if (saved === null) {
			await this.refreshBodies(campaign);
			return false;
		}
		const shown = this.fm;
		this.fm = saved;
		if (JSON.stringify(shown) !== JSON.stringify(saved)) {
			await this.view.pointer.settle();
			this.rebuild();
		}
		return true;
	}

	private async openNote(path: string): Promise<void> {
		const file = this.view.app.vault.getFileByPath(path);
		if (!file) {
			new Notice("That note couldn't be found — it may have been moved or deleted.");
			return;
		}
		const leaf = this.view.app.workspace.getLeaf(true);
		await leaf.openFile(file);
	}

	private async openZeroNote(campaign: CampaignModel): Promise<void> {
		const store = this.view.plugin.store;
		if (!store) return;

		let path = this.zeroPath;
		if (!path) {
			const file = await tryFileOp(
				() => this.ensureZeroNote(campaign, store),
				"Couldn't create the session zero note — check the console for details."
			);
			if (!file) return;
			path = file.path;
			this.zeroPath = path;
			this.rebuild();
		}

		await this.openNote(path);
	}
}

/** "Add character" (docs/plan.md M9): name + player, reusing the same
 * `createPcNote` create-flow as the campaign wizard's party step. */
class AddCharacterModal extends FormModal {
	private name = "";
	private player = "";

	constructor(
		app: App,
		private readonly campaign: CampaignModel,
		private readonly onCreated: () => void
	) {
		super(app);
	}

	protected render(): void {
		this.setTitle("Add character");

		const nameInput = textField(this.contentEl, {
			name: "Name",
			placeholder: "Character name",
			onChange: (value) => {
				this.name = value;
			},
		});
		this.registerFirstInput(nameInput);

		textField(this.contentEl, {
			name: "Player",
			placeholder: "Player name",
			onChange: (value) => {
				this.player = value;
			},
		});

		this.bindEnterToSubmit(this.contentEl, () => this.handleSubmit());
		this.renderButtons(this.contentEl, { ctaText: "Add", onSubmit: () => this.handleSubmit() });
	}

	private async handleSubmit(): Promise<void> {
		const name = this.name.trim();
		if (name.length === 0) {
			new Notice("Give the character a name first.");
			return;
		}

		const created = await tryFileOp(
			() => createPcNote(this.app, this.campaign, name, this.player.trim()),
			`Couldn't create a note for ${name} — check the console for details.`
		);
		if (!created) return;

		this.close();
		this.onCreated();
	}
}
