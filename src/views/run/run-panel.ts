import { Component, Notice, setIcon } from "obsidian";
import { codeBlocksDrawn, renderMarkdown } from "../../lib/rendered-text";
import { renderEmptyState, renderEmptyStateAction, renderCollapsibleSection, renderOpening, RenderScopes, SectionState } from "../panel-kit";
import { announce } from "../../lib/announce";
import { currentPath, findNote, isSameNote } from "../../lib/find-note";
import { updateNoteSection } from "../../lib/note-sections";
import { SectionSaver } from "../../lib/section-saver";
import { PendingWrites } from "../../lib/pending-writes";
import { sectionContent } from "../../lib/sections";
import { parseTaskBulletSection, setTaskDone, taskRef, type TaskRow } from "../../sessions/bullet-list";
import { deriveRunTallies } from "../../sessions/run-derive";
import { autoCarryScenes, latestSession } from "../../sessions/scene-carryover";
import { revealSecret, unrevealSecret } from "../../sessions/secrets-ops";
import { sameSession } from "../../sessions/session-schema";
import { patchSecretFrom, patchSecretIn, patchSession } from "../../sessions/session-files";
import { isSelfWrite } from "../../lib/self-write";
import { DeferredRebuildQueue, focusRegion, forgetPlace, preserveFocus } from "../../lib/focus-preserve";
import { tryFileOp } from "../../lib/notify";
import { UnreadableNote } from "../../lib/unreadable-note";
import { renderHint } from "../../help/hint";
import { rollDice } from "../../tables/dice";
import { formatClockTime, formatElapsed } from "../../lib/format-elapsed";
import { featureShown } from "../../features";
import {
	renderBenchmarkCard,
	renderBossMinionTable,
	renderDifficultyDialsList,
	renderImprovisedDamageTable,
	renderImprovisedDcSection,
	renderLocationMonstersSection,
	renderMonsterStatsByCrTable,
	renderStressEffectsSection,
	renderWildernessTravelSection,
} from "../../dnd5e/dnd5e-cards";
import { openMonsterBuilder } from "../../dnd5e/monster-builder-modal";
import { npcGroup, portentGroup, questGroup, rewardGroup, saveReview } from "./end-review";
import { EndSessionModal, type EndSessionInput } from "./end-session-modal";
import { mountDicePopover, rollDetail, type DiceConfig } from "./dice-popover";
import { mountBottomPane, type BottomPaneHost } from "./bottom-pane";
import { GlancePane } from "./glance-pane";
import { ReferenceCards } from "../reference-cards";
import { SafetyCardModal } from "./safety-card-modal";
import type { CampaignModel } from "../../campaigns/types";
import type { ShownCard } from "../../cards/cards";
import type { Secret, SessionModel } from "../../sessions/types";
import type { LazyCampaignView } from "../lazy-view";

type RunTextSize = "sm" | "md" | "lg";
const TEXT_SIZE_ORDER: readonly RunTextSize[] = ["sm", "md", "lg"];

const UNDO_WINDOW_MS = 5000;
const DICE_TOAST_LEAVE_MS = 1200;
const DICE_TOAST_TOTAL_MS = 1500;

/** What End session has put under one heading so far. */
interface AddedText {
	text: string;
	/** The section without it, and with it. */
	before: string;
	section: string;
}

interface ActivePopover {
	buttonEl: HTMLElement;
	anchorEl: HTMLElement;
	popoverEl: HTMLElement;
}

/**
 * The at-the-table run panel (docs/plan.md M6): read-optimized, big type,
 * one-tap-or-nothing, cannot be accidentally edited — the bottom pane's log
 * input and Notes scratchpad are the only writing surfaces (the scratchpad is
 * the run-screen redesign's deliberate amendment to M6's log-only rule).
 * Shows whatever session Prep currently has selected
 * (`plugin.ui.lastSessionPath`), falling back to the latest.
 *
 * Mirrors `prep-panel.ts`'s self-write soft path / deferred-rebuild
 * architecture (AGENTS.md risk #2), scoped down to those two fields —
 * `DeferredRebuildQueue` guards them, and pending Notes writes are flushed
 * (awaited) before every body re-read.
 */
export class RunPanel {
	private campaign: CampaignModel | null = null;
	private session: SessionModel | null = null;

	private bodyText = "";
	private bodyPath: string | null = null;
	private readonly unreadable = new UnreadableNote();
	private sceneRows: TaskRow[] = [];
	private scenesMalformed = false;
	/** Scene ticks on their way: until they land, `sceneRows` is ahead of the note. */
	private sceneSaves = 0;

	private textSize: RunTextSize;
	private readonly sectionStates = new Map<string, SectionState>();

	/** Scene rows whose detail block is expanded, keyed by scene TEXT (indices
	 * reorder as done rows sink). In-memory; reset on session switch. */
	private readonly expandedScenes = new Set<string>();
	/** Markdown child components for expanded scene details — disposed at the
	 * top of every `renderScenes()` (per-region bucket, not the single slot). */
	private readonly sceneMdBucket: Component[] = [];

	private peekedSecretId: string | null = null;
	private undoVisibleForId: string | null = null;
	/** The sessions the reveal on offer for Undo changed. */
	private revealedIn: string[] = [];
	private readonly revealing = new Set<string>();
	/** By secret, the sessions changed by a reveal that then failed: they
	 * belong to the Undo of the next try. */
	private readonly halfRevealed = new Map<string, string[]>();
	private cancelUndoTimer: (() => void) | null = null;
	/** Cancels the timers of the dice toasts on screen — see `disposeDom`. */
	private readonly diceToastTimers = new Set<() => void>();
	/** One-shot card-flip garnish (docs/plan.md M13): set just before the
	 * re-render that follows a reveal, consumed by that render, then cleared —
	 * so later re-renders (undo timeout, store notifications) don't replay it. */
	private flipSecretId: string | null = null;

	private mdComponent: Component | null = null;
	private activePopover: ActivePopover | null = null;
	/** Last-composed dice pool — reopening the popover keeps the config
	 * (in-memory only, same policy as the other run-mode UI state). */
	private readonly diceConfig: DiceConfig = { count: 1, sides: 20, modifier: 0 };

	/** Pending debounced writers (the Notes scratchpad). FLUSHED, never
	 * dropped — see `flushDebouncers` and prep-panel's identical contract. */
	private readonly pending = new PendingWrites();
	private readonly sections: SectionSaver;
	/** Half-typed log lines by session path, so a redraw or a look at another
	 * tab doesn't drop one. */
	private readonly logDrafts = new Map<string, string>();

	private readonly glancePane: GlancePane;
	private readonly cards: ReferenceCards;

	private shellEl: HTMLElement | null = null;
	private timerEl: HTMLElement | null = null;
	private clockBtnEl: HTMLElement | null = null;
	private scenesListEl: HTMLElement | null = null;
	private secretsListEl: HTMLElement | null = null;

	// Reference drawer: the campaign's cards, and the 5e module's sections.
	// What is open in it is in-memory only, same policy as the other run-mode
	// UI-only state on this class.
	private referenceOpen = false;
	private referenceDrawerEl: HTMLElement | null = null;
	private referenceButtonEl: HTMLElement | null = null;
	private readonly referenceSections = new SectionState();
	/** What the drawer was drawn from (`referenceNow`). */
	private drawnReference = "";
	/** Draws the cards in the drawer. Null once they are there. */
	private drawCards: (() => Promise<void>) | null = null;
	/** Where the drawer was scrolled to when it was closed: it can be redrawn
	 * before it is opened again, and has no cards then. */
	private referenceTop = 0;

	private readonly rebuildQueue: DeferredRebuildQueue;

	/** Per-render listener scopes (panel-kit): "shell" turns over on every
	 * full rebuild, "scenes"/"secrets" on their own hot partial re-renders —
	 * a multi-hour session of toggles/reveals otherwise pins every superseded
	 * DOM tree on the view's cleanup list until close. */
	private readonly renderScopes: RenderScopes;
	private domScope: Component | null = null;

	constructor(
		private readonly view: LazyCampaignView,
		private readonly containerEl: HTMLElement
	) {
		this.renderScopes = new RenderScopes(view);
		this.textSize = this.view.plugin.ui.runTextSize ?? "md";
		this.glancePane = new GlancePane(view, (path) => this.openInNewLeaf(path));
		this.cards = new ReferenceCards(view, this.referenceSections, (path) => this.openInNewLeaf(path));

		this.sections = new SectionSaver(view.app, this.pending);
		this.rebuildQueue = new DeferredRebuildQueue(containerEl, () => void this.doFullRebuildNow(false), view.pointer);
		this.rebuildQueue.bind(
			(el, cb) => this.view.registerDomEvent(el, "focusout", cb),
			(ms, run) => this.view.every(ms, run)
		);

		this.view.perWindow((win, scope) => {
			// The window it is moved to can be the one the players see. Undo goes
			// too: its timer ends with the old window.
			this.clearUndo();
			this.peekedSecretId = null;
			this.renderSecrets();
			scope.registerDomEvent(win.document, "click", (evt) => this.handleOutsideClick(evt));
			// Moving on by keyboard. A press moves the focus too, but turning the
			// secret back then would pull what is pressed from under the finger:
			// the click that follows does it.
			let byKey = false;
			scope.registerDomEvent(win.document, "pointerdown", () => (byKey = false), { capture: true });
			scope.registerDomEvent(win.document, "keydown", () => (byKey = true), { capture: true });
			scope.registerDomEvent(win.document, "focusin", (evt) => {
				if (byKey) this.hidePeekedOutside(evt.composedPath());
			});
			scope.registerDomEvent(win.document, "keydown", (evt) => {
				if (evt.key === "Escape") this.handleEscape();
			});
		});
		this.view.every(1000, () => {
			this.updateTimerText();
			// Another tab in front, by keyboard: no click has turned it back.
			if (!this.containerEl.isShown()) this.hidePeeked();
		});
		const stillHere = (): void => {
			if (this.session) this.view.plugin.runClocks.touch(this.clockPath(this.session));
		};
		for (const type of ["pointerdown", "keydown"] as const) {
			this.view.registerDomEvent(containerEl, type, stillHere, { capture: true });
		}
		this.view.register(() => {
			this.clearUndo();
			this.disposeDom();
			this.sections.retry();
		});
	}

	render(changedPaths?: ReadonlySet<string>): void {
		const plugin = this.view.plugin;
		const campaign = plugin.activeCampaign();
		if (changedPaths === undefined) this.hidePeeked(); // Run was just opened

		if (!campaign) {
			this.campaign = null;
			this.session = null;
			this.clearBoard();
			renderEmptyStateAction(this.containerEl, this.view, {
				title: "No campaign yet",
				body: "The lazy way: a pitch, six truths, a front or two — fifteen minutes and you're ready for session zero.",
				ctaText: "Create your campaign",
				onCta: () => this.view.openCampaignCreation(),
			});
			return;
		}

		const campaignChanged = !this.campaign || this.campaign.path !== campaign.path;
		this.campaign = campaign;
		if (campaignChanged) this.referenceTop = 0;

		const store = plugin.store;
		const sessions = store ? store.sessionsOf(campaign.path) : [];

		if (sessions.length === 0) {
			this.session = null;
			this.clearBoard();
			renderEmptyStateAction(this.containerEl, this.view, {
				title: "Nothing to run yet.",
				body: "A session starts with prep: eight steps, about thirty minutes.",
				ctaText: "Start session 1",
				onCta: () => void this.view.startSession(campaign),
			});
			return;
		}

		const desiredPath = plugin.ui.lastSessionPath;
		const found = desiredPath ? sessions.find((s) => s.path === desiredPath) : undefined;
		const nextSession = found ?? sessions[0];
		const openPath = this.session?.path;
		if (openPath !== undefined && openPath !== nextSession.path && currentPath(this.view.app, openPath) === nextSession.path) {
			this.followRename(openPath, nextSession);
		}
		const sessionSwitched = campaignChanged || !this.session || this.session.path !== nextSession.path;
		if (changedPaths === undefined || !this.session || sessionSwitched) {
			this.session = nextSession;
			void this.doFullRebuildNow(sessionSwitched);
			return;
		}

		const shown = this.session;
		const ownSave = isSelfWrite(nextSession.path);
		// Until our own last save is indexed the store's copy is the older one:
		// a secret just revealed would turn face-down again.
		if (!ownSave || changedPaths.has(nextSession.path)) this.session = nextSession;

		// Only our own saves (a reveal can write several sessions), and what
		// they changed is on screen already.
		const onlyOwnSaves = changedPaths.size > 0 && [...changedPaths].every((path) => isSelfWrite(path));
		// Another tab can have changed the campaign's system, or its packs.
		if (onlyOwnSaves && sameSession(shown, this.session) && this.referenceNow(campaign) === this.drawnReference) {
			this.updateTimerText();
			void this.sections.isCurrent(nextSession.path).then((current) => {
				if (!current) this.rebuildQueue.request();
			});
			return;
		}

		this.rebuildQueue.request();
	}

	// ---- Rebuild ------------------------------------------------------------

	/** The open session's note was renamed: same session. */
	private followRename(from: string, session: SessionModel): void {
		this.session = session;
		const move = <T>(map: Map<string, T>): void => {
			const value = map.get(from);
			if (value !== undefined) map.set(session.path, value);
		};
		move(this.sectionStates);
		move(this.logDrafts);
	}

	private async readBody(path: string): Promise<string> {
		const file = findNote(this.view.app, path);
		return file ? this.view.app.vault.cachedRead(file) : "";
	}

	private async doFullRebuildNow(sessionSwitched: boolean): Promise<void> {
		const session = this.session;
		if (!session) return;

		if (sessionSwitched) {
			this.peekedSecretId = null;
			this.clearUndo();
			this.halfRevealed.clear();
			this.closePopover();
			this.glancePane.resetForSession();
			this.expandedScenes.clear();
		}

		// Only another try to read it: leave the saves that failed alone, or each
		// try would fail with a notice of its own.
		const isRetry = this.unreadable.is(session.path);
		if (!isRetry) {
			// The clock, the scenes and "End session" are the new session's at
			// once, so the one before can't stay on screen until this is read.
			if (!this.isBodyOf(session.path)) {
				this.clearBoard();
				renderOpening(this.containerEl);
			}
			this.unreadable.clear();
			this.sections.retry();
		}
		// Land pending pinned writes BEFORE the body re-read — otherwise the
		// rebuilt Notes textarea re-seeds from a disk body older than what
		// was just typed.
		let body: string;
		try {
			do {
				body = await this.pending.readSettled(() => this.readBody(session.path));
			} while ((await this.view.pointer.settle()) || this.pending.busy);
		} catch (error) {
			this.handleUnreadable(session, error);
			return;
		}
		if (this.session?.path !== session.path) return; // switched again mid-await
		if (isRetry) {
			this.unreadable.clear();
			return this.doFullRebuildNow(false);
		}
		this.bodyText = this.sections.draw(session.path, body);
		this.bodyPath = session.path;
		preserveFocus(this.containerEl, () => this.fullRebuild());
	}

	/** True if `bodyText` belongs to the note at `path`. */
	private isBodyOf(path: string): boolean {
		return this.bodyPath !== null && isSameNote(this.view.app, this.bodyPath, path);
	}

	private clearBoard(): void {
		const focusWasInside = this.containerEl.contains(this.containerEl.doc.activeElement);
		this.disposeDom();
		this.containerEl.empty();
		this.shellEl = null;
		this.timerEl = null;
		this.clockBtnEl = null;
		this.scenesListEl = null;
		this.secretsListEl = null;
		this.referenceDrawerEl = null;
		this.referenceButtonEl = null;
		this.bodyText = "";
		this.bodyPath = null;
		this.unreadable.clear();
		if (focusWasInside) focusRegion(this.containerEl);
	}

	private handleUnreadable(session: SessionModel, error: unknown): void {
		if (this.session?.path !== session.path) return;
		this.rebuildQueue.requestLater();
		if (this.unreadable.is(session.path)) return;
		this.unreadable.report(session.path, `the note of session ${session.session}`, error);
		if (this.isBodyOf(session.path)) return;
		this.containerEl.empty();
		renderEmptyState(this.containerEl, "This session's note can't be read right now.");
	}

	/** Render-time listener registration — routes to the current full
	 * rebuild's scope (falling back to the view before the first rebuild).
	 * Generic function, not an inline arrow, for the same type-unification
	 * reason as prep-panel's pass-through. */
	private reg = <K extends keyof HTMLElementEventMap>(
		el: HTMLElement,
		type: K,
		cb: (evt: HTMLElementEventMap[K]) => void
	): void => {
		(this.domScope ?? this.view).registerDomEvent(el, type, cb);
	};

	/** Resolves when the rendered Markdown is in as well. */
	private async fullRebuild(): Promise<void> {
		this.disposeDom();
		this.domScope = this.renderScopes.next("shell");
		this.containerEl.empty();

		const session = this.session;
		const campaign = this.campaign;
		if (!session || !campaign) return;

		this.readScenes();

		const shell = this.containerEl.createDiv({ cls: `strong-start-run-shell is-text-${this.textSize}` });
		this.shellEl = shell;

		const topBar = shell.createDiv({ cls: "strong-start-run-topbar" });
		this.renderTopBar(topBar, session, campaign);

		// One dismissible line, then never again — run mode stays distraction-
		// free, but the face-down peek interaction is invisible until explained.
		renderHint(
			shell,
			this.view,
			this.view.plugin,
			"run-secrets",
			"Secrets stay face-down while players can see your screen — tap one to peek, then mark it revealed."
		);

		const board = shell.createDiv({ cls: "strong-start-run-board", attr: { "data-scroll": `run-${session.path}` } });
		const mainCol = board.createDiv({ cls: "strong-start-run-main" });
		const glanceCol = board.createDiv({ cls: "strong-start-run-glance", attr: { "data-key": "run-glance" } });

		const strongStartSection = mainCol.createDiv({ cls: "strong-start-run-section strong-start-run-strong-start" });
		strongStartSection.createDiv({ cls: "strong-start-run-section-label", text: "Strong start" });
		const strongStartBody = strongStartSection.createDiv({ cls: "strong-start-run-strong-start-body" });
		const strongStart = this.renderStrongStart(strongStartBody, session);

		// Scenes and Secrets are collapsible (run-screen redesign: they were
		// the panel's biggest space hogs). The collapsible body is built once
		// and CSS-toggled, so `renderScenes()`/`renderSecrets()` partial
		// re-renders keep pointing at live elements. They share one row —
		// equal-width columns on wide panes, stacking on narrow ones.
		const state = this.sectionStateFor(session.path);
		const sectionsRow = mainCol.createDiv({ cls: "strong-start-run-sections-row" });

		let sceneDetails: Promise<unknown> = Promise.resolve();
		const scenesSection = sectionsRow.createDiv({ cls: "strong-start-run-section" });
		renderCollapsibleSection(scenesSection, this.view, state, "scenes", "Scenes", (body) => {
			this.scenesListEl = body.createDiv({ cls: "strong-start-run-scene-list" });
			sceneDetails = this.drawScenes(this.scenesListEl);
		});

		const secretCount = session.secrets.filter((s) => !s.archived).length;
		const secretsSection = sectionsRow.createDiv({ cls: "strong-start-run-section" });
		renderCollapsibleSection(
			secretsSection,
			this.view,
			state,
			"secrets",
			secretCount > 0 ? `Secrets (${secretCount})` : "Secrets",
			(body) => {
				this.secretsListEl = body.createDiv({ cls: "strong-start-run-secret-list" });
				this.renderSecrets();
			}
		);

		const glance = this.glancePane.render(glanceCol, session, campaign, this.bodyText, this.sectionStateFor(session.path));

		mountBottomPane(shell.createDiv(), this.bottomPaneHost(), session.path, this.bodyText);

		const cards = this.renderReferenceDrawer(shell, campaign);

		this.updateTimerText();
		await Promise.all([strongStart, sceneDetails, glance, cards]);
	}

	private disposeDom(): void {
		this.closePopover();
		for (const cancel of this.diceToastTimers) cancel();
		this.diceToastTimers.clear();
		// Teardown safety net (view close, empty states): fire-and-forget
		// flush. Rebuilds go through `readSettled` first, which awaits.
		this.pending.release();
		this.glancePane.dispose();
		for (const component of this.sceneMdBucket) this.view.removeChild(component);
		this.sceneMdBucket.length = 0;
		if (this.mdComponent) {
			this.view.removeChild(this.mdComponent);
			this.mdComponent = null;
		}
	}

	// ---- Top bar --------------------------------------------------------------

	private renderTopBar(container: HTMLElement, session: SessionModel, campaign: CampaignModel): void {
		container.empty();

		// Two spans, not one string: the campaign half is CSS-hidden on phones
		// (the header directly above already names the campaign), so the top
		// bar keeps a readable "Session N" instead of truncating to nothing.
		const sessionLabel = container.createDiv({ cls: "strong-start-run-session-label" });
		sessionLabel.createSpan({ text: `Session ${session.session}` });
		sessionLabel.createSpan({
			cls: "strong-start-run-session-campaign",
			text: ` · ${campaign.name}`,
		});

		const clock = container.createDiv({ cls: "strong-start-run-timer" });
		this.clockBtnEl = clock.createEl("button", {
			cls: "strong-start-run-icon-button",
			attr: { type: "button", "data-key": "run-clock" },
		});
		this.timerEl = clock.createSpan({ attr: { role: "timer" } });
		this.reg(clock, "click", () => {
			if (this.session) this.view.plugin.runClocks.toggle(this.clockPath(this.session));
			this.updateTimerText();
		});

		const diceAnchor = container.createDiv({ cls: "strong-start-run-popover-anchor", attr: { "data-key": "run-dice" } });
		const diceBtn = diceAnchor.createEl("button", {
			cls: "strong-start-run-icon-button",
			attr: { "aria-label": "Roll d20", type: "button" },
		});
		setIcon(diceBtn, "dices");
		this.reg(diceBtn, "click", () => this.rollD20Toast());

		const chevronBtn = diceAnchor.createEl("button", {
			cls: "strong-start-run-icon-button strong-start-run-chevron",
			attr: { "aria-label": "More roll options", "aria-expanded": "false", type: "button" },
		});
		setIcon(chevronBtn, "chevron-down");
		this.reg(chevronBtn, "click", () =>
			this.togglePopover(chevronBtn, diceAnchor, (el) => this.buildDicePopover(el))
		);

		const safetyBtn = container.createEl("button", {
			cls: "strong-start-run-icon-button",
			attr: { "aria-label": "Safety tools", type: "button" },
		});
		setIcon(safetyBtn, "shield");
		this.reg(safetyBtn, "click", () => this.openSafetyCard(campaign));

		this.referenceButtonEl = null;
		if (this.hasReference(campaign)) {
			const referenceBtn = container.createEl("button", {
				cls: "strong-start-run-icon-button",
				attr: { "aria-label": "Reference", "aria-expanded": String(this.referenceOpen), type: "button" },
			});
			setIcon(referenceBtn, "book-open");
			this.referenceButtonEl = referenceBtn;
			this.reg(referenceBtn, "click", (evt) => {
				evt.stopPropagation();
				this.setReferenceOpen(!this.referenceOpen);
				// By keyboard the drawer would be the last thing Tab gets to.
				if (this.referenceOpen && evt.detail === 0) this.referenceDrawerEl?.querySelector("button")?.focus();
			});
		}

		// One item, so that a narrow bar moves both to its second row: the menu
		// opens to the left, and alone at the start of a row it would open past
		// the edge.
		const end = container.createDiv({ cls: "strong-start-run-topbar-end" });
		const endBtn = end.createEl("button", {
			cls: "mod-warning strong-start-run-end-button",
			text: "End session",
		});
		// Read `this.session` at click time — the top bar isn't rebuilt on the
		// self-write soft path, so a captured `session` would predate any
		// reveals/scene ticks made since it was built.
		this.reg(endBtn, "click", () => {
			if (this.session) this.openEndSessionModal(this.session);
		});

		const overflowAnchor = end.createDiv({ cls: "strong-start-run-popover-anchor", attr: { "data-key": "run-more" } });
		const overflowBtn = overflowAnchor.createEl("button", {
			cls: "strong-start-run-icon-button",
			attr: { "aria-label": "More options", "aria-expanded": "false", type: "button" },
		});
		setIcon(overflowBtn, "ellipsis");
		this.reg(overflowBtn, "click", () =>
			this.togglePopover(overflowBtn, overflowAnchor, (el) => this.buildOverflowPopover(el))
		);
	}

	private updateTimerText(): void {
		const button = this.clockBtnEl;
		if (!this.timerEl || !button || !this.session) return;
		const clocks = this.view.plugin.runClocks;
		const path = this.clockPath(this.session);
		const time = clocks.time(path);
		const running = clocks.running(path);
		this.timerEl.setText(formatElapsed(time));

		const label = running ? "Pause the clock" : time > 0 ? "Resume the clock" : "Start the clock";
		if (button.getAttribute("aria-label") === label) return;
		button.setAttribute("aria-label", label);
		setIcon(button, running ? "pause" : "play");
	}

	/** Something was done in `session` at the table, so it is on — unless this
	 * is a look back at one already played. */
	private startClock(session: SessionModel): void {
		if (session.status === "played") return;
		this.view.plugin.runClocks.act(this.clockPath(session));
		this.updateTimerText();
	}

	/** A clock moves with its note at once, `session` only when the store has
	 * indexed the rename. */
	private clockPath(session: SessionModel): string {
		return currentPath(this.view.app, session.path);
	}

	// ---- Popovers (d20 options, overflow menu) --------------------------------

	private togglePopover(buttonEl: HTMLElement, anchorEl: HTMLElement, build: (el: HTMLElement) => void): void {
		if (this.activePopover?.buttonEl === buttonEl) {
			this.closePopover();
			return;
		}
		this.closePopover();
		const popoverEl = anchorEl.createDiv({ cls: "strong-start-run-popover" });
		build(popoverEl);
		this.activePopover = { buttonEl, anchorEl, popoverEl };
		buttonEl.setAttribute("aria-expanded", "true");
	}

	private closePopover(): void {
		if (!this.activePopover) return;
		const { buttonEl, popoverEl } = this.activePopover;
		this.activePopover = null;
		if (popoverEl.contains(popoverEl.doc.activeElement)) buttonEl.focus();
		popoverEl.remove();
		buttonEl.setAttribute("aria-expanded", "false");
	}

	private handleOutsideClick(evt: MouseEvent): void {
		// The path as it was when the click began: one of our own controls may
		// have replaced its element by now (the drawer's party steppers, the
		// clock's icon), and `contains()` would call that a click outside.
		const path = evt.composedPath();
		const isIn = (el: HTMLElement | null | undefined): boolean => el != null && path.includes(el);
		if (this.activePopover && !isIn(this.activePopover.anchorEl)) this.closePopover();
		this.hidePeekedOutside(path);
		// The drawer is there to be used next to the board, so ticking a scene
		// or opening an NPC, which redraw what was clicked, leaves it open.
		const redrawn = !(evt.target as Node).isConnected;
		if (this.referenceOpen && !redrawn && !isIn(this.referenceDrawerEl) && !isIn(this.referenceButtonEl)) this.setReferenceOpen(false);
	}

	/** The GM is busy somewhere else now, with the mouse or the keyboard. */
	private hidePeekedOutside(path: readonly EventTarget[]): void {
		if (!this.secretsListEl || !path.includes(this.secretsListEl)) this.hidePeeked();
	}

	/** Closes what is open on top of the board, or turns a peeked secret back. */
	private handleEscape(): void {
		this.closePopover();
		this.hidePeeked();
		if (this.referenceOpen) this.setReferenceOpen(false);
	}

	private buildDicePopover(el: HTMLElement): void {
		mountDicePopover(
			el,
			{
				registerDomEvent: (target, type, cb) => this.reg(target, type, cb),
				rng: this.view.plugin.rng,
				onRoll: (result, config) => {
					// Garnish only a lone d20 (judged on the natural die, so
					// `1d20+5` rolling a 20 still earns it; `2d20`/`3d6` never do).
					const natural = config.count === 1 && config.sides === 20;
					this.showDiceToast(String(result.total), {
						detail: rollDetail(result),
						nat20: natural && result.rolls[0] === 20,
						nat1: natural && result.rolls[0] === 1,
					});
				},
				onAdvantage: (keepHigh) => {
					this.closePopover();
					this.rollAdvantage(keepHigh);
				},
			},
			this.diceConfig
		);
	}

	private buildOverflowPopover(el: HTMLElement): void {
		el.empty();
		const row = el.createDiv({ cls: "strong-start-run-textsize-row" });
		row.createSpan({ text: "Text size" });
		const minusBtn = row.createEl("button", {
			cls: "strong-start-run-icon-button",
			text: "A−",
			attr: { "aria-label": "Smaller text", type: "button" },
		});
		const plusBtn = row.createEl("button", {
			cls: "strong-start-run-icon-button",
			text: "A+",
			attr: { "aria-label": "Larger text", type: "button" },
		});
		this.reg(minusBtn, "click", () => this.stepTextSize(-1));
		this.reg(plusBtn, "click", () => this.stepTextSize(1));

		const session = this.session;
		if (!session || this.view.plugin.runClocks.time(this.clockPath(session)) === 0) return;
		const resetBtn = el.createEl("button", { text: "Reset clock", attr: { type: "button" } });
		this.reg(resetBtn, "click", () => {
			this.view.plugin.runClocks.reset(this.clockPath(session));
			this.updateTimerText();
			this.closePopover();
		});
	}

	private stepTextSize(direction: number): void {
		const idx = TEXT_SIZE_ORDER.indexOf(this.textSize);
		const next = TEXT_SIZE_ORDER[Math.min(TEXT_SIZE_ORDER.length - 1, Math.max(0, idx + direction))];
		if (next === this.textSize) return;
		this.textSize = next;
		this.view.plugin.ui.runTextSize = next;
		void this.view.plugin.persist();
		for (const size of TEXT_SIZE_ORDER) this.shellEl?.toggleClass(`is-text-${size}`, size === this.textSize);
	}

	// ---- Dice toast -------------------------------------------------------

	private rollD20Toast(): void {
		this.closePopover();
		const result = rollDice("1d20", this.view.plugin.rng);
		if (!result) return;
		this.showDiceToast(String(result.total), { nat20: result.total === 20, nat1: result.total === 1 });
	}

	private rollAdvantage(keepHigh: boolean): void {
		const rng = this.view.plugin.rng;
		const a = rollDice("1d20", rng);
		const b = rollDice("1d20", rng);
		if (!a || !b) return;
		const kept = keepHigh ? Math.max(a.total, b.total) : Math.min(a.total, b.total);
		// The kept die is still a natural d20 — it earns the same garnish
		// (docs/plan.md: gold ring / wry shake "on the d20 toast only").
		this.showDiceToast(`${a.total} / ${b.total} → ${kept}`, {
			nat20: kept === 20,
			nat1: kept === 1,
			spoken: `Rolled ${kept}, out of ${a.total} and ${b.total}`,
		});
	}

	private showDiceToast(
		display: string,
		options?: { nat20?: boolean; nat1?: boolean; detail?: string; spoken?: string }
	): void {
		if (!this.shellEl) return;
		announce(this.shellEl, options?.spoken ?? `Rolled ${display}`);
		const toast = this.shellEl.createDiv({ cls: "strong-start-run-dice-toast" });
		if (options?.nat20) toast.addClass("is-nat20");
		if (options?.nat1) toast.addClass("is-nat1");
		toast.createDiv({ cls: "strong-start-run-dice-toast-total", text: display });
		if (options?.detail) toast.createDiv({ cls: "strong-start-run-dice-toast-detail", text: options.detail });

		// Pooled and cleared in `disposeDom` rather than one `view.register`
		// closure per toast, which would grow the view's cleanup list
		// unbounded over a long session of rolls.
		const cancelLeave = this.later(DICE_TOAST_LEAVE_MS, () => toast.addClass("is-leaving"));
		const cancelRemove = this.later(DICE_TOAST_TOTAL_MS, () => {
			toast.remove();
			this.diceToastTimers.delete(cancelLeave);
			this.diceToastTimers.delete(cancelRemove);
		});
		this.diceToastTimers.add(cancelLeave);
		this.diceToastTimers.add(cancelRemove);
	}

	/** A timeout in the window the view is in now, which is also the one to
	 * cancel it in. Returns the cancel. */
	private later(ms: number, run: () => void): () => void {
		const win = this.containerEl.win;
		const handle = win.setTimeout(run, ms);
		return () => win.clearTimeout(handle);
	}

	// ---- Strong start (read-aloud, rendered markdown) -------------------------

	private async renderStrongStart(container: HTMLElement, session: SessionModel): Promise<void> {
		const text = sectionContent(this.bodyText, "Strong start");
		if (text.length === 0) {
			renderEmptyState(container, "No strong start yet — add one in prep step 2.");
			return;
		}

		if (this.mdComponent) this.view.removeChild(this.mdComponent);
		const component = this.view.addChild(new Component());
		this.mdComponent = component;
		await renderMarkdown(this.view.app, text, container, session.path, component);
		await codeBlocksDrawn(container, component);
	}

	// ---- Scenes (one-tap checklist) --------------------------------------------

	private renderScenes(): void {
		const container = this.scenesListEl;
		if (container) preserveFocus(container, () => this.drawScenes(container));
	}

	/** Resolves when the details of the open scenes are in as well. */
	private async drawScenes(container: HTMLElement): Promise<void> {
		const details: Array<Promise<void>> = [];
		const scope = this.renderScopes.next("scenes");
		for (const component of this.sceneMdBucket) this.view.removeChild(component);
		this.sceneMdBucket.length = 0;
		container.empty();

		if (this.scenesMalformed) {
			const banner = container.createDiv({ cls: "strong-start-malformed-banner" });
			banner.createSpan({ text: "Scenes were edited outside the board — open the note to fix formatting." });
			const openBtn = banner.createEl("button", { text: "Open note" });
			scope.registerDomEvent(openBtn, "click", () => void this.openInNewLeaf(this.session?.path));
			return;
		}

		if (this.sceneRows.length === 0) {
			renderEmptyState(container, "No scenes yet — add some in prep step 3.");
			return;
		}

		const indexed = this.sceneRows.map((row, index) => ({ row, index }));
		const ordered = [...indexed.filter((e) => !e.row.done), ...indexed.filter((e) => e.row.done)];

		for (const { row, index } of ordered) {
			const { text, nth } = taskRef(this.sceneRows, index);
			const key = `run-scene-${nth}-${text}`;
			// A row wrapper, not one big <button> — the detail chevron is its
			// own button, and nesting buttons is invalid HTML that breaks tap
			// handling on mobile.
			// `has-detail` stands in for a :has() selector (store lint: broad
			// invalidation) — the chevron's presence is known right here.
			const wrap = container.createDiv({
				cls: `strong-start-run-scene-row${row.done ? " is-done" : ""}${row.detail ? " has-detail" : ""}`,
				attr: { "data-key": key },
			});
			const toggle = wrap.createEl("button", {
				cls: "strong-start-run-scene-toggle",
				attr: { type: "button", "aria-pressed": row.done ? "true" : "false" },
			});
			const icon = toggle.createSpan({ cls: "strong-start-run-scene-check" });
			setIcon(icon, row.done ? "check-circle" : "circle");
			toggle.createSpan({ cls: "strong-start-run-scene-text", text: row.text });
			scope.registerDomEvent(toggle, "click", () => void this.toggleScene(index));

			const detail = row.detail;
			if (!detail) continue;

			const expanded = this.expandedScenes.has(row.text);
			// `clickable-icon` opts out of Obsidian's default button chrome
			// (background + fixed height) so the chevron overlays the pill.
			const expandBtn = wrap.createEl("button", {
				cls: "strong-start-run-scene-expand clickable-icon",
				attr: {
					type: "button",
					"aria-label": expanded ? "Hide scene detail" : "Show scene detail",
					"aria-expanded": expanded ? "true" : "false",
					"data-key": `${key}-detail`,
				},
			});
			setIcon(expandBtn, expanded ? "chevron-down" : "chevron-right");
			scope.registerDomEvent(expandBtn, "click", () => {
				if (!this.expandedScenes.delete(row.text)) this.expandedScenes.add(row.text);
				forgetPlace(container);
				this.renderScenes();
			});

			if (expanded) {
				const detailEl = container.createDiv({ cls: "strong-start-run-scene-detail" });
				const component = this.view.addChild(new Component());
				this.sceneMdBucket.push(component);
				const rendered = renderMarkdown(this.view.app, detail, detailEl, this.session?.path ?? "", component);
				details.push(rendered.then(() => codeBlocksDrawn(detailEl, component)));
			}
		}
		await Promise.all(details);
	}

	/** Take the scenes from the cached note. Returns false if they are the ones
	 * already held. */
	private readScenes(): boolean {
		const { rows, malformed } = parseTaskBulletSection(sectionContent(this.bodyText, "Scenes"));
		if (malformed === this.scenesMalformed && JSON.stringify(rows) === JSON.stringify(this.sceneRows)) return false;
		this.sceneRows = rows;
		this.scenesMalformed = malformed;
		return true;
	}

	/** Shows the tick at once, changes that one line in the note, then shows
	 * what the note says: a scene another device added, or the tick taken back
	 * if it couldn't be saved. */
	private async toggleScene(index: number): Promise<void> {
		const session = this.session;
		const row = this.sceneRows[index];
		if (!session || !row) return;

		const scene = taskRef(this.sceneRows, index);
		const done = !row.done;
		row.done = done;
		this.renderScenes();
		if (done) this.startClock(session);

		let gone = false;
		this.sceneSaves++;
		const saved = await this.pending.track(
			tryFileOp(
				() =>
					updateNoteSection(this.view.app, session.path, "Scenes", (section) => {
						const ticked = setTaskDone(section, scene, done);
						gone = ticked === null;
						return ticked;
					}),
				"Couldn't save that scene — check the console for details."
			)
		);
		this.sceneSaves--;
		this.adoptBody(session.path, "Scenes", saved);
		if (gone) new Notice("That scene was changed outside this tab, so it wasn't ticked.");

		if (this.sceneSaves > 0) return; // the last one to land shows the result
		await this.view.pointer.settle();
		if (this.session?.path === session.path && this.sceneSaves === 0 && this.readScenes()) this.renderScenes();
	}

	// ---- Secrets (tap-to-peek, mark revealed, transient undo) ------------------

	private renderSecrets(): void {
		const container = this.secretsListEl;
		const session = this.session;
		if (container && session) preserveFocus(container, () => this.drawSecrets(container, session));
	}

	private drawSecrets(container: HTMLElement, session: SessionModel): void {
		const scope = this.renderScopes.next("secrets");
		container.empty();

		const secrets = session.secrets.filter((s) => !s.archived);
		if (secrets.length === 0) {
			renderEmptyState(container, "No secrets yet — add some in prep step 4.");
			return;
		}
		secrets.forEach((secret, index) => this.renderSecretCard(scope, container, secret, index + 1));
		this.flipSecretId = null;
	}

	private renderSecretCard(scope: Component, container: HTMLElement, secret: Secret, number: number): void {
		const revealed = secret.revealed === true;
		const peeked = this.peekedSecretId === secret.id;

		const card = container.createDiv({
			cls: `strong-start-run-secret-card${revealed ? " is-revealed" : peeked ? " is-peeked" : " is-hidden"}${
				this.flipSecretId === secret.id ? " is-flipping" : ""
			}`,
			attr: { "data-key": `run-secret-${secret.id}` },
		});

		// A tap anywhere on the card counts; the button in it is for the keyboard.
		const face = revealed
			? card
			: card.createEl("button", {
					cls: "strong-start-run-secret-toggle",
					attr: { type: "button", "aria-expanded": String(peeked), "data-key": `run-secret-toggle-${secret.id}` },
				});
		const icon = face.createSpan({ cls: "strong-start-run-secret-icon" });
		setIcon(icon, revealed ? "unlock" : "lock");

		if (revealed || peeked) {
			face.createDiv({ cls: "strong-start-run-secret-text", text: secret.text });
		} else {
			// One bar, one line — hidden secrets are a compact masked row now
			// (run-screen redesign), not a three-bar card.
			face.setAttribute("aria-label", `Peek at secret ${number}`);
			const mask = face.createDiv({ cls: "strong-start-run-secret-mask" });
			mask.createSpan({ cls: "strong-start-run-secret-mask-bar" });
		}

		if (!revealed) {
			scope.registerDomEvent(card, "click", (evt) => {
				evt.stopPropagation();
				this.handleSecretTap(secret.id);
			});
		}

		if (!revealed && peeked) {
			const markBtn = card.createEl("button", { cls: "mod-cta strong-start-run-secret-mark", text: "Mark revealed" });
			scope.registerDomEvent(markBtn, "click", (evt) => {
				evt.stopPropagation();
				void this.markRevealed(secret.id);
			});
		}

		if (revealed && this.undoVisibleForId === secret.id) {
			const revealedIn = this.revealedIn;
			const undoBtn = card.createEl("button", { cls: "strong-start-run-secret-undo", text: "Undo" });
			scope.registerDomEvent(undoBtn, "click", (evt) => {
				evt.stopPropagation();
				void this.unreveal(secret.id, revealedIn);
			});
		}

		// Once the transient Undo fades, revealed secrets keep a quiet re-hide
		// affordance — a mis-tap or a "they didn't actually learn this" call
		// shouldn't require leaving run mode. Same overlay pattern as the
		// scene-detail chevron; hidden while Undo is showing (one affordance
		// at a time).
		if (revealed && this.undoVisibleForId !== secret.id) {
			const hideBtn = card.createEl("button", {
				cls: "strong-start-run-secret-hide clickable-icon",
				attr: { type: "button", "aria-label": "Hide this secret again" },
			});
			setIcon(hideBtn, "eye-off");
			scope.registerDomEvent(hideBtn, "click", (evt) => {
				evt.stopPropagation();
				void this.unreveal(secret.id, null);
			});
		}
	}

	private hidePeeked(): void {
		if (this.peekedSecretId === null) return;
		this.peekedSecretId = null;
		this.renderSecrets();
	}

	private handleSecretTap(id: string): void {
		this.peekedSecretId = this.peekedSecretId === id ? null : id;
		this.renderSecrets();
	}

	/** The latest copy of a secret decides its state, so a reveal in an older
	 * session has to reach the sessions after it as well. */
	private async markRevealed(id: string): Promise<void> {
		const session = this.session;
		// A second click would find nothing left to change, and leave Undo with
		// nothing to take back. It can come as late as the redraw, which waits
		// for the mouse.
		if (!session || this.revealing.has(id)) return;

		this.revealing.add(id);
		try {
			const changed = this.halfRevealed.get(id) ?? [];
			const saved = await this.pending.track(
				tryFileOp(
					() => patchSecretFrom(this.view.app, this.campaignSessions(), session.path, id, revealSecret, changed),
					"Couldn't mark that secret revealed — check the console for details."
				)
			);
			if (saved !== null) this.halfRevealed.delete(id);
			else if (this.session?.path === session.path) this.halfRevealed.set(id, changed);
			if (saved === null) return;
			this.startClock(session);
			await this.view.pointer.settle();
			if (this.session?.path !== session.path) return;

			this.peekedSecretId = null;
			this.session = { ...this.session, secrets: revealSecret(this.session.secrets, id) };
			this.flipSecretId = id;
			// Nothing to undo if another device had revealed it already.
			if (saved.length > 0) this.showUndoFor(id, saved);
			this.renderSecrets();
		} finally {
			this.revealing.delete(id);
		}
	}

	/** Undo right after a reveal takes back exactly what it changed
	 * (`revealedIn`); "Hide" later on (null) hides the secret from this session
	 * onwards. Which of the two is fixed when the button is drawn, so a second
	 * click, or one just as Undo runs out, never does more than it says. */
	private async unreveal(id: string, revealedIn: readonly string[] | null): Promise<void> {
		const session = this.session;
		if (!session) return;

		const result = await this.pending.track(
			tryFileOp(
				() =>
					revealedIn
						? patchSecretIn(this.view.app, revealedIn, id, unrevealSecret)
						: patchSecretFrom(this.view.app, this.campaignSessions(), session.path, id, unrevealSecret),
				"Couldn't undo that reveal — check the console for details."
			)
		);
		if (result === null) return;
		await this.view.pointer.settle();
		if (this.session?.path !== session.path) return;

		if (this.undoVisibleForId === id) this.clearUndo();
		this.session = { ...this.session, secrets: unrevealSecret(this.session.secrets, id) };
		this.renderSecrets();
	}

	private campaignSessions(): SessionModel[] {
		return this.campaign ? (this.view.plugin.store?.sessionsOf(this.campaign.path) ?? []) : [];
	}

	private showUndoFor(id: string, revealedIn: string[]): void {
		this.clearUndo();
		this.undoVisibleForId = id;
		this.revealedIn = revealedIn;
		// Torn down by `clearUndo` (next reveal, or the view closing).
		this.cancelUndoTimer = this.later(UNDO_WINDOW_MS, () => {
			this.cancelUndoTimer = null;
			if (this.undoVisibleForId === id) {
				this.undoVisibleForId = null;
				this.view.pointer.whenFree(() => this.renderSecrets());
			}
		});
	}

	private clearUndo(): void {
		this.cancelUndoTimer?.();
		this.cancelUndoTimer = null;
		this.undoVisibleForId = null;
	}

	// ---- Glance column — see glance-pane.ts (master-detail focus pane) ---------

	private sectionStateFor(path: string): SectionState {
		let state = this.sectionStates.get(path);
		if (!state) {
			state = new SectionState();
			this.sectionStates.set(path, state);
		}
		return state;
	}

	private async openInNewLeaf(path: string | undefined): Promise<void> {
		if (!path) return;
		const file = this.view.app.vault.getFileByPath(path);
		if (!file) {
			new Notice("That note couldn't be found — it may have been moved or deleted.");
			return;
		}
		const leaf = this.view.app.workspace.getLeaf(true);
		await leaf.openFile(file);
	}

	// ---- Reference drawer ---------------------------------------------------

	private shows5e(campaign: CampaignModel): boolean {
		return featureShown(this.view.plugin.settings, "dnd5e", campaign);
	}

	private cardsOf(campaign: CampaignModel): ShownCard[] {
		return this.view.plugin.store?.cardsOf(campaign, "run") ?? [];
	}

	private hasReference(campaign: CampaignModel): boolean {
		return this.shows5e(campaign) || this.cardsOf(campaign).length > 0;
	}

	/** What the drawer shows, but for the text of the cards. */
	private referenceNow(campaign: CampaignModel): string {
		return JSON.stringify([
			this.shows5e(campaign),
			this.cardsOf(campaign),
			this.view.plugin.store?.packSays(campaign, "monstersName"), // over the list beside the scenes
		]);
	}

	/** Built once per `fullRebuild`, if there is anything to show, and toggled
	 * open/closed via a CSS class rather than rebuilt — the benchmark card's
	 * manual-override steppers live inside it, and rebuilding on every toggle
	 * would reset them for no reason. The notes of the cards are read when it is
	 * first open. Resolves when their text is there, if it is open now. */
	private async renderReferenceDrawer(shell: HTMLElement, campaign: CampaignModel): Promise<void> {
		this.drawnReference = this.referenceNow(campaign);
		this.referenceDrawerEl = null;
		if (!this.hasReference(campaign)) {
			this.referenceOpen = false;
			this.referenceTop = 0;
			return;
		}

		const drawer = shell.createDiv({ cls: "strong-start-run-reference" });
		this.referenceDrawerEl = drawer;
		drawer.toggleClass("is-open", this.referenceOpen);
		drawer.setAttribute("aria-hidden", this.referenceOpen ? "false" : "true");

		const header = drawer.createDiv({ cls: "strong-start-run-reference-header" });
		header.createEl("h3", { text: "Reference" });
		const closeBtn = header.createEl("button", {
			cls: "strong-start-run-icon-button",
			attr: { "aria-label": "Close reference", type: "button" },
		});
		setIcon(closeBtn, "x");
		this.reg(closeBtn, "click", () => this.setReferenceOpen(false));

		const body = drawer.createDiv({ cls: "strong-start-run-reference-body" });
		const cardsEl = body.createDiv({ cls: "strong-start-run-reference-cards" });
		const scope = this.domScope ?? this.view;
		const drawCards = (): Promise<void> => {
			this.drawCards = null;
			// Not before: without the cards, its position means nothing.
			drawer.setAttribute("data-scroll", "run-reference");
			return this.cards.render(cardsEl, scope, this.cardsOf(campaign));
		};
		this.drawCards = drawCards;
		if (this.shows5e(campaign)) this.render5eReference(body, campaign);
		if (this.referenceOpen) await drawCards();
	}

	private render5eReference(body: HTMLElement, campaign: CampaignModel): void {
		const pcs = this.view.plugin.store?.pcsOf(campaign.path) ?? [];

		const buildRow = body.createDiv({ cls: "strong-start-run-reference-build-row" });
		const buildBtn = buildRow.createEl("button", { text: "Build a monster" });
		this.reg(buildBtn, "click", () => {
			void openMonsterBuilder(this.view.plugin.app, {
				campaign,
				partyLevels: pcs.map((pc) => pc.level).filter((level): level is number => level !== undefined),
			});
		});

		renderCollapsibleSection(body, this.view, this.referenceSections, "benchmark", "Encounter benchmark", (sectionBody) =>
			renderBenchmarkCard(sectionBody, { owner: this.view, pcs })
		);
		renderCollapsibleSection(body, this.view, this.referenceSections, "dcs", "Improvised DCs", (sectionBody) =>
			renderImprovisedDcSection(sectionBody)
		);
		renderCollapsibleSection(body, this.view, this.referenceSections, "damage", "Improvised damage", (sectionBody) =>
			renderImprovisedDamageTable(sectionBody)
		);
		renderCollapsibleSection(body, this.view, this.referenceSections, "stats", "Monster stats by CR", (sectionBody) =>
			renderMonsterStatsByCrTable(sectionBody, this.view)
		);
		renderCollapsibleSection(body, this.view, this.referenceSections, "boss-minions", "Boss and minions", (sectionBody) =>
			renderBossMinionTable(sectionBody, this.view)
		);
		renderCollapsibleSection(body, this.view, this.referenceSections, "location-monsters", "Monsters by location", (sectionBody) =>
			renderLocationMonstersSection(sectionBody, this.view)
		);
		renderCollapsibleSection(body, this.view, this.referenceSections, "dials", "Difficulty dials", (sectionBody) =>
			renderDifficultyDialsList(sectionBody)
		);
		renderCollapsibleSection(body, this.view, this.referenceSections, "travel", "Wilderness travel", (sectionBody) =>
			renderWildernessTravelSection(sectionBody)
		);
		renderCollapsibleSection(body, this.view, this.referenceSections, "stress", "Stress effects", (sectionBody) =>
			renderStressEffectsSection(sectionBody)
		);
	}

	private setReferenceOpen(open: boolean): void {
		const drawer = this.referenceDrawerEl;
		if (this.referenceOpen && drawer) this.referenceTop = drawer.scrollTop;
		this.referenceOpen = open;
		if (!open && drawer?.contains(drawer.doc.activeElement)) this.referenceButtonEl?.focus();
		drawer?.toggleClass("is-open", open);
		drawer?.setAttribute("aria-hidden", open ? "false" : "true");
		this.referenceButtonEl?.setAttribute("aria-expanded", String(open));
		if (open && drawer && this.drawCards) preserveFocus(drawer, this.drawCards, new Map([["run-reference", this.referenceTop]]));
	}

	// ---- Safety card ------------------------------------------------------

	private openSafetyCard(campaign: CampaignModel): void {
		const zero = this.view.plugin.store?.sessionZeroOf(campaign.path);
		new SafetyCardModal(this.view.app, zero?.lines ?? [], zero?.veils ?? []).open();
	}

	// ---- Bottom pane (log history + notes scratchpad) ---------------------------

	private bottomPaneHost(): BottomPaneHost {
		const plugin = this.view.plugin;
		return {
			registerDomEvent: (el, type, cb) => this.reg(el, type, cb),
			registerDebounce: (debouncer) => this.pending.add(debouncer),
			appendLog: (path, text) => this.pending.track(this.appendLog(path, text)),
			writeSectionAt: async (path, heading, content) => void (await this.sections.save(path, heading, content)),
			logDraft: () => this.logDrafts.get(this.session?.path ?? "") ?? "",
			setLogDraft: (path, text) => void this.logDrafts.set(currentPath(this.view.app, path), text),
			paneState: () => ({ open: plugin.ui.runBottomOpen ?? false, tab: plugin.ui.runBottomTab ?? "log" }),
			setPaneState: (next) => {
				if (next.open !== undefined) plugin.ui.runBottomOpen = next.open;
				if (next.tab !== undefined) plugin.ui.runBottomTab = next.tab;
				void plugin.persist();
			},
		};
	}

	/** Returns false when the write failed (the pane rolls its optimistic
	 * history row back) — `tryFileOp` has already surfaced the Notice. */
	private async appendLog(path: string, text: string): Promise<boolean> {
		if (this.session && isSameNote(this.view.app, this.session.path, path)) this.startClock(this.session);
		const line = `- ${formatClockTime(new Date())} ${text}`;
		const saved = await tryFileOp(
			() =>
				updateNoteSection(this.view.app, path, "Log", (existing) =>
					existing.length > 0 ? `${existing}\n${line}` : line
				),
			"Couldn't save that log entry — check the console for details."
		);
		this.adoptBody(path, "Log", saved);
		return saved !== null;
	}

	/** Keep the cached body in step with a section this panel changed and has
	 * already redrawn — the self-write soft path never re-reads it. A write
	 * that worked also means notes that couldn't be saved before can go in now. */
	private adoptBody(path: string, heading: string, body: string | null): void {
		if (body === null) return;
		if (this.isBodyOf(path)) this.bodyText = body;
		this.sections.redrawn(path, heading, body);
		this.sections.retry(path);
	}

	// ---- End session ------------------------------------------------------

	private openEndSessionModal(session: SessionModel): void {
		const { app, plugin } = this.view;
		const { campaign } = this;
		if (!campaign) return;
		const tallies = deriveRunTallies(session, this.sceneRows);
		// Carry-forward lands in the next NEW session: max existing number + 1
		// (not session.session + 1 — the GM may be re-running an older session).
		const all = [session, ...this.campaignSessions()];
		const nextSessionNumber = Math.max(...all.map((s) => s.session)) + 1;
		// Scenes only carry from the latest session, so re-running an older
		// one shows no scene notice.
		const sceneCarryCount =
			autoCarryScenes(plugin.settings) && latestSession(all)?.path === session.path
				? tallies.scenesTotal - tallies.scenesDone
				: 0;
		const added = new Map<string, AddedText>();
		new EndSessionModal(app, {
			tallies,
			nextSessionNumber,
			sceneCarryCount,
			review: [
				questGroup(app, plugin.store?.questsOf(campaign.path) ?? []),
				rewardGroup(app, session, this.isBodyOf(session.path) ? this.bodyText : ""),
				npcGroup(app, session, plugin.store?.npcNotesOf(campaign.path) ?? []),
			],
			portents: portentGroup(app, campaign),
			onSubmit: (input) => this.handleEndSession(campaign, session, added, input),
			// Not the dashboard: it lists open secrets, and the players are still
			// at the table.
			onEnded: () => this.view.setMode("home", "sessions"),
		}).open();
	}

	/** Returns false when something couldn't be saved: the dialog stays open
	 * with what was filled in. `added` is what its earlier tries did get into the
	 * note, so that the next one replaces that instead of repeating it. */
	private async handleEndSession(
		campaign: CampaignModel,
		session: SessionModel,
		added: Map<string, AddedText>,
		{ recap, stars, wishes, ticks, looseEnds }: EndSessionInput
	): Promise<boolean> {
		// The dialog starts out empty, so what the note already has under these
		// headings (an earlier recap, say) is added to, never replaced.
		const addTo = async (heading: string, text: string): Promise<void> => {
			const earlier = added.get(heading);
			if (text === (earlier?.text ?? "")) return;
			let before = "";
			const saved = await updateNoteSection(this.view.app, session.path, heading, (current) => {
				before = current === earlier?.section ? earlier.before : current;
				return [before, text].filter((part) => part.length > 0).join("\n\n");
			});
			added.set(heading, { text, before, section: sectionContent(saved, heading) });
		};

		const failed = await tryFileOp(async () => {
			await addTo("Recap", recap);
			// Stars & wishes land in their OWN section, not the recap — the
			// player-recap export shares `## Recap` verbatim, and table
			// feedback is the GM's working material, not story-so-far.
			const feedback = [
				stars.length > 0 ? `**Stars:** ${stars}` : null,
				wishes.length > 0 ? `**Wishes:** ${wishes}` : null,
			]
				.filter((line): line is string => line !== null)
				.join("\n\n");
			await addTo("Stars and wishes", feedback);
			const unsaved = await saveReview(this.view.app, campaign, session, ticks, looseEnds);
			// Last, so that a session that has ended has been saved.
			if (unsaved.length === 0) await patchSession(this.view.app, session.path, (fm) => ({ ...fm, status: "played" }));
			return unsaved;
		}, "Couldn't end the session — check the console for details.");
		if (failed === null) return false;
		if (failed.length > 0) {
			const it = failed.length === 1 ? "it" : "them";
			new Notice(`The session hasn't ended yet. This couldn't be saved: ${failed.join(", ")}. Try again, or untick or clear ${it}.`, 10000);
			return false;
		}

		this.view.plugin.runClocks.pause(this.clockPath(session));
		return true;
	}
}
