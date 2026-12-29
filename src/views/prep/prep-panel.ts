import { DropdownComponent, Menu, Notice, setIcon, type Component } from "obsidian";
import { renderEmptyState, renderEmptyStateAction, renderOpening, RenderScopes, SectionState, showMenu } from "../panel-kit";
import { ReferenceCards } from "../reference-cards";
import { CARD_PLACES } from "../../cards/card-schema";
import { STEPS, type StepDef } from "../../sessions/steps";
import { selectSession } from "../../sessions/session-select";
import { sameSession, toSessionFm, type SessionFm } from "../../sessions/session-schema";
import { laterCopies } from "../../sessions/carryover";
import { patchSession, type SecretChange } from "../../sessions/session-files";
import { parseBulletSection, parseTaskBulletSection } from "../../sessions/bullet-list";
import { rewardsIn } from "../../sessions/rewards";
import { sessionBefore } from "../../sessions/scene-carryover";
import { buildSessionSheet } from "../../sessions/session-sheet";
import { sectionContent, withSection } from "../../lib/sections";
import { currentPath, findNote, isSameNote } from "../../lib/find-note";
import { updateNoteSection } from "../../lib/note-sections";
import { SectionSaver } from "../../lib/section-saver";
import { PendingWrites } from "../../lib/pending-writes";
import { ActiveTime } from "../../lib/active-time";
import { isSelfWrite } from "../../lib/self-write";
import { DeferredRebuildQueue, Drafts, focusKey, focusRegion, isEditingWithin, preserveFocus } from "../../lib/focus-preserve";
import { tryFileOp } from "../../lib/notify";
import { UnreadableNote } from "../../lib/unreadable-note";
import { isMobile, isPhone } from "../../lib/platform";
import { renderHint } from "../../help/hint";
import { renderCharactersStep } from "./steps/characters";
import { renderStrongStartStep } from "./steps/strong-start";
import { renderScenesStep } from "./steps/scenes";
import { renderSecretsStep } from "./steps/secrets";
import { renderLocationsStep } from "./steps/locations";
import { renderNpcsStep } from "./steps/npcs";
import { renderMonstersStep } from "./steps/monsters";
import { renderRewardsStep } from "./steps/rewards";
import type { OtherNotes, StepContext } from "./step-context";
import type { CampaignModel } from "../../campaigns/types";
import type { SessionModel } from "../../sessions/types";
import type { LazyCampaignView } from "../lazy-view";

const PREP_TICK_MS = 5000;
const REREAD_MS = 4000;

interface SessionPatch {
	path: string;
	mutate: (fm: SessionFm) => SessionFm;
	/** Its save failed, and it isn't on its way again. */
	failed: boolean;
}

/**
 * The Prep board: master (8-step) list + a right-pane workspace per step. See
 * AGENTS.md risk #2 for the focus-preserve/self-write architecture this panel
 * hinges on — read `src/lib/self-write.ts` and `src/lib/focus-preserve.ts`
 * before changing the render()/rebuild plumbing below.
 */
export class PrepPanel {
	private campaign: CampaignModel | null = null;
	private session: SessionModel | null = null;
	private sessions: SessionModel[] = [];
	private activeStepId: string = STEPS[0].id;

	private bodyText = "";
	private bodyPath: string | null = null;
	/** Counts the rebuilds, so that a slow one can't put older text back. */
	private rebuilds = 0;
	private drawnRebuild = 0;
	private otherNotes: (OtherNotes & { rebuild: number; paths: string; isIncomplete: boolean }) | null = null;
	private readonly unreadable = new UnreadableNote();
	/** Says so, above the steps. */
	private statusEl: HTMLElement | null = null;

	/** Null until the board is first drawn: a save can finish before that. */
	private toolbarEl: HTMLElement | null = null;
	private boardEl: HTMLElement | null = null;
	private masterListEl: HTMLElement | null = null;
	/** The step (of which session) the list was last scrolled to. */
	private stripShows = "";
	private workspaceEl: HTMLElement | null = null;
	/** Phone master→detail (docs/plan.md M12): false = the step list is the
	 * screen, true = the active step's workspace is, with a back header. Only
	 * consulted on phones — desktop always shows both panes side by side. */
	private phoneDetailOpen = false;

	private readonly rebuildQueue: DeferredRebuildQueue;
	private suggesters: Array<{ close(): void }> = [];
	private readonly pending = new PendingWrites();
	private readonly sections: SectionSaver;
	private readonly drafts = new Drafts();
	private readonly cards: ReferenceCards;
	/** Edits their note doesn't have yet, the oldest first: on their way, or the
	 * save failed. Those stay on screen, and go in with the next edit or at the
	 * next redraw. */
	private unsavedPatches: SessionPatch[] = [];
	private patchQueue: Promise<unknown> = Promise.resolve();
	/** The just-created session this panel is waiting to see indexed. */
	private awaitingPath: string | null = null;
	/** Per-render listener scopes (panel-kit): each region's re-render frees
	 * the previous render's listeners instead of pinning the old DOM tree on
	 * the view's cleanup list — the master list re-renders after every write. */
	private readonly renderScopes: RenderScopes;
	/** The current workspace render's scope — `registerDomEvent` (the pass-
	 * through every step editor gets via StepContext) routes here. */
	private workspaceScope: Component | null = null;

	/** Prep timer (docs/plan.md M13): active prep minutes per session path,
	 * in-memory only — it counts THIS sitting, not lifetime prep, and a stale
	 * cross-restart total would make the under-30-minutes toast lie. Only time
	 * at the board counts: visible, in the window in front, and not left alone
	 * for minutes (`ActiveTime`). */
	private readonly prepElapsedMs = new Map<string, number>();
	private readonly activeTime = new ActiveTime(PREP_TICK_MS);
	private prepTimerEl: HTMLElement | null = null;

	constructor(
		private readonly view: LazyCampaignView,
		private readonly containerEl: HTMLElement
	) {
		this.renderScopes = new RenderScopes(view);
		this.sections = new SectionSaver(view.app, this.pending);
		// Closed at first: the board should stay scannable.
		this.cards = new ReferenceCards(view, new SectionState(true), (path) => this.openNote(path));
		this.rebuildQueue = new DeferredRebuildQueue(containerEl, () => void this.doFullRebuildNow(), view.pointer);
		this.rebuildQueue.bind(
			(el, cb) => this.view.registerDomEvent(el, "focusout", cb),
			(ms, run) => this.view.every(ms, run)
		);
		const { vault } = this.view.app;
		this.view.registerEvent(vault.on("rename", (file, from) => this.drafts.noteMoved(containerEl, from, file.path)));
		this.view.registerEvent(vault.on("delete", (file) => this.drafts.noteMoved(containerEl, file.path, null)));
		this.view.registerDomEvent(containerEl, "keydown", (evt) => this.handleKeydown(evt));
		this.view.every(PREP_TICK_MS, () => this.tickPrepTimer());
		this.view.every(REREAD_MS, () => {
			if (this.session && this.otherNotes?.isIncomplete) void this.readOtherNotes(this.session, this.rebuilds);
		});
		// Anywhere in the window: a dialog, or a note open next to the board, is
		// prep as well.
		this.view.perWindow((win, scope) => {
			const onInput = (): void => this.activeTime.input(Date.now());
			for (const type of ["keydown", "pointerdown", "wheel"] as const) {
				scope.registerDomEvent(win.document, type, onInput, { capture: true, passive: true });
			}
		});
		this.view.register(() => {
			this.disposeTransient();
			this.retryFailed();
		});
	}

	private tickPrepTimer(): void {
		const session = this.session;
		const present = session !== null && this.containerEl.isShown() && this.containerEl.doc.hasFocus();
		const spent = this.activeTime.tick(Date.now(), present);
		if (!session || spent === 0) return;
		this.prepElapsedMs.set(session.path, (this.prepElapsedMs.get(session.path) ?? 0) + spent);
		this.updatePrepTimerText();
	}

	private prepMinutes(path: string): number {
		return Math.floor((this.prepElapsedMs.get(path) ?? 0) / 60000);
	}

	/** Quiet by design: nothing at all until the first full minute. */
	private updatePrepTimerText(): void {
		const el = this.prepTimerEl;
		const session = this.session;
		if (!el || !session) return;
		const minutes = this.prepMinutes(session.path);
		el.setText(minutes >= 1 ? `Prep: ${minutes} min` : "");
	}

	/**
	 * `changedPaths` is undefined for a fresh mount / mode switch (always a
	 * full rebuild). Otherwise it's a campaign-store notification: the
	 * plugin's own write to the open session note takes the "soft path"
	 * (in-memory refresh + master-list/toolbar only); a genuinely external
	 * change defers the rebuild while the user is mid-edit (the M2 acceptance
	 * criterion) and runs immediately otherwise.
	 */
	render(changedPaths?: ReadonlySet<string>): void {
		const plugin = this.view.plugin;
		const campaign = plugin.activeCampaign();

		if (!campaign) {
			this.campaign = null;
			this.session = null;
			this.removeBoard();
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

		const store = plugin.store;
		const sessions = store ? store.sessionsOf(campaign.path) : [];
		this.sessions = sessions;

		const created = plugin.createdSession?.campaignPath === campaign.path ? plugin.createdSession.path : undefined;
		const selection = selectSession(sessions, {
			remembered: plugin.ui.lastSessionPath,
			created,
			current: this.session?.path,
		});

		if (selection.kind === "waiting") {
			this.renderWaiting(created ?? "");
			return;
		}
		this.awaitingPath = null;

		if (selection.kind === "none") {
			this.session = null;
			this.removeBoard();
			renderEmptyStateAction(this.containerEl, this.view, {
				title: `Nothing prepped for ${campaign.name}.`,
				body: "Eight steps, about thirty minutes — that's the whole job.",
				ctaText: "Start session 1",
				onCta: () => void this.view.startSession(campaign),
			});
			return;
		}

		// Honor the shared selection (`ui.lastSessionPath`): Run mode and the
		// dashboard key off it, and prep's own dropdown keeps it in sync — so
		// a divergence means another surface (e.g. the dashboard's "Continue
		// prep" card) deliberately re-pointed it, and prep must follow instead
		// of keeping whatever older session its dropdown last had open.
		const openPath = this.session?.path;
		const renamed = openPath !== undefined && openPath !== selection.session.path && this.isNoteAt(openPath, selection.session.path);
		if (renamed) this.followRename(openPath, selection.session);
		const sessionSwitched = campaignChanged || this.session?.path !== selection.session.path;
		if (sessionSwitched) {
			this.setSession(selection.session);
			this.activeStepId = STEPS[0].id;
			this.phoneDetailOpen = false;
		}

		if (changedPaths === undefined || sessionSwitched || !this.session) {
			// A fresh mount/mode switch re-reads the BODY but `this.session`
			// (the fm model) would otherwise stay whatever object this panel
			// last held — stale against any external fm change that happened
			// while the panel was hidden (hidden panels get no store
			// notifications; e.g. an entity rename updating this session's
			// npc wikilinks from the World tab). Re-point it at the store's
			// current model for the same path before rebuilding.
			if (!sessionSwitched) this.adoptIndexedSession(sessions);
			void this.doFullRebuildNow();
			return;
		}

		const path = this.session.path;

		if (changedPaths.has(path) && isSelfWrite(path)) {
			// Our own write to the open session note: refresh the in-memory
			// model and the non-focus-risk chrome (master-list circles/
			// summaries, toolbar progress), but never rebuild the active
			// step's own workspace DOM — it's already showing what was just
			// typed (the self-write "soft path"). Unless the note says something
			// else: another device's edit, or a save made in another tab.
			const shown = this.session;
			this.adoptIndexedSession(sessions, changedPaths);
			this.refreshChrome();
			if (!sameSession(shown, this.session)) this.rebuildQueue.request();
			else {
				void this.sections.isCurrent(path).then((current) => {
					if (!current) this.rebuildQueue.request();
					// A redraw does this too. Whatever locked the note may be done.
					else if (!this.pending.busy) this.retryFailed(path);
				});
			}
			return;
		}

		// Either the session note changed externally (the M2 acceptance
		// scenario), or some other managed note changed that a step reads
		// from the store directly (a PC/NPC/location note — the
		// Characters/Locations/NPCs steps don't have their own path to
		// check against `changedPaths`). Either way: defer while the user is
		// mid-edit, rebuild immediately otherwise.
		this.adoptIndexedSession(sessions, changedPaths);
		this.rebuildQueue.request();
	}

	/** True if the note a write was pinned to is the one now at `path`. */
	private isNoteAt(pinned: string, path: string): boolean {
		return currentPath(this.view.app, pinned) === path;
	}

	/** The open session's note was renamed: same session, same step. */
	private followRename(from: string, session: SessionModel): void {
		this.session = this.withUnsaved(session);
		const elapsed = this.prepElapsedMs.get(from);
		if (elapsed !== undefined) this.prepElapsedMs.set(session.path, elapsed);
	}

	/** Take the store's copy of the open session — unless one of our own saves
	 * is still on its way into the index, which makes the store's copy the
	 * older one (a chip just turned into a link would turn back). */
	private adoptIndexedSession(sessions: readonly SessionModel[], changedPaths?: ReadonlySet<string>): void {
		const path = this.session?.path;
		if (path === undefined || this.pending.busy) return;
		if (changedPaths && isSelfWrite(path) && !changedPaths.has(path)) return;
		const indexed = sessions.find((s) => s.path === path);
		if (indexed) this.session = this.withUnsaved(indexed);
	}

	/** Shown for the moment between creating a session note and the store
	 * indexing it; the store's notification re-renders the panel. Gives up
	 * after a few seconds so a note the store never files under this campaign
	 * can't lock the board. */
	private renderWaiting(path: string): void {
		if (this.awaitingPath === path) return;
		this.awaitingPath = path;
		this.session = null;
		const focusWasInside = this.containerEl.contains(this.containerEl.doc.activeElement);
		this.removeBoard();
		renderEmptyState(this.containerEl, "Opening the new session…");
		if (focusWasInside) focusRegion(this.containerEl);
		this.containerEl.win.setTimeout(() => {
			if (this.awaitingPath !== path) return;
			this.awaitingPath = null;
			// Hidden panels get no notifications, so this proves nothing then.
			if (!this.containerEl.isShown()) return;
			this.view.plugin.createdSession = null;
			new Notice(`The new session didn't show up on the board. Its note is ${path}.`);
			this.render();
		}, 5000);
	}

	private handleKeydown(evt: KeyboardEvent): void {
		// Alt+R (docs/plan.md M13): roll inspiration for the field being
		// worked on — i.e. the active step's inspire control. Deliberately
		// BEFORE the typing guard: rolling mid-type is exactly the use case
		// (the chip renders below; the caret never moves).
		if (evt.altKey && !evt.ctrlKey && !evt.metaKey && evt.key.toLowerCase() === "r") {
			const rollBtn = this.workspaceEl?.querySelector<HTMLElement>(".strong-start-inspire-button");
			if (rollBtn) {
				evt.preventDefault();
				rollBtn.click();
			}
			return;
		}

		// Alt+1–8: go to a step. Never while the GM is typing in a field, where
		// it would take the editor away mid-edit. Ctrl/Cmd+digit does it too, but
		// only gets here if Obsidian's own "Go to tab" shortcuts are off.
		const typingIn = evt.targetNode;
		if (typingIn?.instanceOf(HTMLInputElement) || typingIn?.instanceOf(HTMLTextAreaElement)) return;
		if (evt.altKey === (evt.ctrlKey || evt.metaKey)) return;
		// The key, not what it types: with Alt that is "¡" on a Mac.
		const digit = /^(?:Digit|Numpad)(\d)$/.exec(evt.code)?.[1];
		const step = STEPS.find((s) => String(s.number) === digit);
		if (!step) return;
		evt.preventDefault();
		this.showStep(step.id);
	}

	/** True if `bodyText` belongs to the note at `path`. */
	private isBodyOf(path: string): boolean {
		return this.bodyPath !== null && isSameNote(this.view.app, this.bodyPath, path);
	}

	private async readBody(path: string): Promise<string> {
		const file = findNote(this.view.app, path);
		return file ? this.view.app.vault.cachedRead(file) : "";
	}

	private async doFullRebuildNow(): Promise<void> {
		const session = this.session;
		if (!session) return;
		const rebuild = ++this.rebuilds;
		// Only another try to read it: leave the message there, and the saves that
		// failed alone, or each try would fail with a notice of its own.
		const isRetry = this.unreadable.is(session.path);
		if (!isRetry) {
			this.unreadable.clear();
			if (!this.isBodyOf(session.path)) {
				this.clearBoard();
				renderOpening(this.statusEl ?? this.containerEl);
			}
			this.retryFailed();
		}
		void this.readOtherNotes(session, rebuild);
		// Everything typed so far must be in the note BEFORE it is read back:
		// the rebuild seeds the editors from what this read returns, and the
		// next keystroke saves the whole editor.
		let body: string;
		try {
			do {
				body = await this.pending.readSettled(() => this.readBody(session.path));
			} while ((await this.view.pointer.settle()) || this.pending.busy);
		} catch (error) {
			if (rebuild >= this.drawnRebuild) this.handleUnreadable(session, error);
			return;
		}
		if (this.session?.path !== session.path) return; // switched again while awaiting
		if (rebuild < this.drawnRebuild) return;
		if (isRetry) {
			this.unreadable.clear();
			return this.doFullRebuildNow();
		}
		// The GM began to type while the note was being read.
		if (this.isBodyOf(session.path) && isEditingWithin(this.containerEl)) {
			this.rebuildQueue.requestLater();
			return;
		}
		this.drawnRebuild = rebuild;
		this.bodyText = this.sections.draw(session.path, body);
		this.bodyPath = session.path;
		preserveFocus(this.containerEl, () => this.fullRebuild());
	}

	/** Another session was picked. Its predecessor's fields go at once, not when
	 * the note has been read: what is typed in them is saved in that one. */
	private clearBoard(): void {
		if (!this.workspaceEl) {
			this.containerEl.empty();
			return;
		}
		this.clearWorkspace();
		this.statusEl?.empty();
		this.bodyText = "";
		this.bodyPath = null;
		this.refreshChrome();
	}

	private clearWorkspace(): void {
		const workspaceEl = this.workspaceEl;
		if (!workspaceEl) return;
		const focusWasInside = workspaceEl.contains(workspaceEl.doc.activeElement);
		this.disposeTransient();
		const scope = this.renderScopes.next("workspace");
		this.workspaceScope = scope;
		workspaceEl.empty();
		this.renderPhoneHeader(workspaceEl, scope);
		if (focusWasInside) focusRegion(workspaceEl);
	}

	/** Make room for something that isn't a session. */
	private removeBoard(): void {
		this.disposeTransient();
		this.containerEl.empty();
		this.toolbarEl = null;
		this.statusEl = null;
		this.boardEl = null;
		this.masterListEl = null;
		this.workspaceEl = null;
		this.bodyText = "";
		this.bodyPath = null;
		this.unreadable.clear();
	}

	private handleUnreadable(session: SessionModel, error: unknown): void {
		if (this.session?.path !== session.path) return;
		this.rebuildQueue.requestLater();
		if (this.unreadable.is(session.path)) return;
		this.unreadable.report(session.path, `the note of session ${session.session}`, error);
		if (this.isBodyOf(session.path)) return;
		// Without a board there would be no way to another session.
		if (!this.workspaceEl) void this.fullRebuild();
		this.statusEl?.empty();
		if (this.statusEl) renderEmptyState(this.statusEl, "This session's note can't be read right now.");
	}

	/** What "Since last time" shows. Read beside the board, never ahead of it:
	 * without these notes there is still a session to prepare. One that can't be
	 * read is tried again, and until then what it said before stands. */
	private async readOtherNotes(session: SessionModel, rebuild: number): Promise<void> {
		const read = async (path: string | undefined): Promise<string | null> => {
			if (path === undefined) return "";
			try {
				return await this.readBody(path);
			} catch (error) {
				if (!this.otherNotes?.isIncomplete) console.error(`Strong Start: couldn't read ${path}`, error);
				return null;
			}
		};
		const paths = this.pathsOfOtherNotes(session);
		const [readPrior, readCampaign] = await Promise.all([
			read(sessionBefore(this.sessions, session)?.path),
			read(this.campaign?.path),
		]);
		const shown = this.otherNotes;
		if (shown && rebuild < shown.rebuild) return;
		const before = shown?.paths === paths ? shown : null;
		const prior = readPrior ?? before?.prior ?? null;
		const campaign = readCampaign ?? before?.campaign ?? null;
		this.otherNotes = { prior, campaign, rebuild, paths, isIncomplete: readPrior === null || readCampaign === null };

		// The board was faster, and shows what it had.
		const isBehind = this.drawnRebuild >= rebuild && this.session?.path === session.path && this.activeStepId === "characters";
		const isNew = before?.prior !== prior || before.campaign !== campaign;
		if (isBehind && isNew) this.view.pointer.whenFree(() => preserveFocus(this.containerEl, () => this.renderWorkspace()));
	}

	private pathsOfOtherNotes(session: SessionModel): string {
		return `${sessionBefore(this.sessions, session)?.path}\n${this.campaign?.path}`;
	}

	/** Save again what couldn't be before, in the note at `path` or in any. */
	private retryFailed(path?: string): void {
		this.sections.retry(path);
		const failed = this.unsavedPatches.filter((patch) => patch.failed);
		for (const note of new Set(failed.map((patch) => currentPath(this.view.app, patch.path)))) {
			if (path === undefined || this.isNoteAt(path, note)) void this.savePatches(note);
		}
	}

	/** Resolves when the step is drawn to the end. */
	private fullRebuild(): Promise<void> {
		const strip = this.masterListEl;
		const scrolledTo = strip?.isShown() && this.stripShows === this.openStep() ? strip.scrollLeft : null;
		this.disposeTransient();
		this.containerEl.empty();

		const shell = this.containerEl.createDiv({ cls: "strong-start-prep-shell" });
		renderHint(
			shell,
			this.view,
			this.view.plugin,
			"prep-board",
			"Work top to bottom or skip around — mark a step done when it's done enough."
		);
		this.toolbarEl = shell.createDiv({ cls: "strong-start-prep-toolbar" });
		this.statusEl = shell.createDiv({ cls: "strong-start-prep-status", attr: { "aria-live": "polite" } });
		const board = shell.createDiv({ cls: "strong-start-prep-board" });
		this.boardEl = board;
		this.masterListEl = board.createDiv({ cls: "strong-start-prep-master", attr: { "data-scroll": "prep-steps" } });
		this.workspaceEl = board.createDiv({ cls: "strong-start-prep-workspace", attr: { "data-key": "prep-workspace" } });

		this.renderToolbar();
		this.renderMasterList();
		this.scrollToActiveStep();
		// The same step as before: leave the strip where the GM has scrolled it.
		if (scrolledTo !== null) this.masterListEl.scrollLeft = scrolledTo;
		const drawn = this.renderWorkspace();
		this.updatePhoneLayout();
		return drawn;
	}

	/** Reflect the phone master→detail state as a board class (CSS shows one
	 * pane or the other under `body.is-phone`; desktop ignores the class). */
	private updatePhoneLayout(): void {
		this.boardEl?.toggleClass("is-phone-detail", this.phoneDetailOpen);
	}

	private openPhoneDetail(stepId: string): void {
		this.phoneDetailOpen = true;
		this.updatePhoneLayout();
		this.showStep(stepId);
		if (this.workspaceEl) focusRegion(this.workspaceEl);
	}

	private closePhoneDetail(): void {
		this.phoneDetailOpen = false;
		this.renderMasterList();
		this.updatePhoneLayout();
		if (this.masterListEl) focusKey(this.masterListEl, `step-open-${this.activeStepId}`);
	}

	private showStep(stepId: string): void {
		const workspaceEl = this.workspaceEl;
		const focusWasInside = workspaceEl?.contains(workspaceEl.doc.activeElement) === true;
		this.activeStepId = stepId;
		this.renderMasterList();
		this.scrollToActiveStep();
		void this.renderWorkspace();
		// Not on a button of the same name, as a redraw would: it is another step.
		if (workspaceEl && focusWasInside) focusRegion(workspaceEl);
	}

	private disposeTransient(): void {
		this.drafts.keep(this.containerEl);
		for (const suggest of this.suggesters) suggest.close();
		this.suggesters = [];
		this.pending.release();
	}

	/** Sets the open session and syncs `plugin.ui.lastSessionPath` — the
	 * shared selection Run mode reads so its picker agrees with whatever Prep
	 * currently shows (docs/plan.md M6). */
	private setSession(session: SessionModel | null): void {
		this.session = session && this.withUnsaved(session);
		if (!session) return;
		this.view.plugin.ui.lastSessionPath = session.path;
		void this.view.plugin.persist();
	}

	// ---- Toolbar ------------------------------------------------------------

	/** Redraw the step list and toolbar after a save, leaving the editor being
	 * typed in alone. */
	private refreshChrome(): void {
		this.view.pointer.whenFree(() => {
			this.renderMasterList();
			this.renderToolbar();
		});
	}

	private renderToolbar(): void {
		const toolbarEl = this.toolbarEl;
		if (toolbarEl) preserveFocus(toolbarEl, () => this.drawToolbar(toolbarEl));
	}

	private drawToolbar(toolbarEl: HTMLElement): void {
		const scope = this.renderScopes.next("toolbar");
		toolbarEl.empty();
		const campaign = this.campaign;
		const session = this.session;
		if (!campaign || !session) return;

		const selectorEl = toolbarEl.createDiv({ cls: "strong-start-prep-session-selector" });
		const dropdown = new DropdownComponent(selectorEl);
		dropdown.selectEl.setAttribute("data-key", "prep-session");
		dropdown.selectEl.setAttribute("aria-label", "Session");
		for (const s of this.sessions) {
			dropdown.addOption(s.path, `Session ${s.session}${s.status === "played" ? " — played" : ""}`);
		}
		dropdown.setValue(session.path);
		dropdown.onChange((value) => {
			const target = this.sessions.find((s) => s.path === value);
			if (!target) return;
			this.setSession(target);
			this.activeStepId = STEPS[0].id;
			void this.doFullRebuildNow();
		});

		// Not in the dropdown: there an arrow key too many would create a note.
		const newBtn = selectorEl.createEl("button", {
			cls: "strong-start-icon-button",
			attr: { "aria-label": "New session", type: "button" },
		});
		setIcon(newBtn, "plus");
		scope.registerDomEvent(newBtn, "click", () => void this.view.startSession(campaign));

		const openNoteBtn = toolbarEl.createEl("button", { cls: "strong-start-prep-open-note", text: "Open note" });
		scope.registerDomEvent(openNoteBtn, "click", () => void this.openNote(session.path));

		const runBtn = toolbarEl.createEl("button", { cls: "mod-cta", text: "Run" });
		scope.registerDomEvent(runBtn, "click", () => {
			this.setSession(session);
			this.view.setMode("run");
		});

		// One item, so that a narrow toolbar never leaves the menu alone on a row.
		const end = toolbarEl.createDiv({ cls: "strong-start-prep-toolbar-end" });
		this.prepTimerEl = end.createSpan({ cls: "strong-start-prep-timer" });
		this.updatePrepTimerText();

		end.createSpan({
			cls: "strong-start-prep-progress",
			text: `${session.stepsDone.length} of ${STEPS.length}`,
		});

		const overflowBtn = end.createEl("button", {
			cls: "strong-start-icon-button",
			attr: { "aria-label": "More actions", type: "button" },
		});
		setIcon(overflowBtn, "ellipsis");
		scope.registerDomEvent(overflowBtn, "click", (evt) => {
			const menu = new Menu();
			// The button for this is left out of a narrow toolbar.
			menu.addItem((item) =>
				item
					.setTitle("Open session note")
					.setIcon("file-text")
					.onClick(() => void this.openNote(session.path))
			);
			menu.addItem((item) =>
				item
					.setTitle("Copy session sheet")
					.setIcon("clipboard-copy")
					.onClick(() => void this.copySessionSheet())
			);
			showMenu(menu, evt);
		});
	}

	/** One-page markdown prep sheet for the open session, straight to the
	 * clipboard (docs/plan.md delight detail) — pure builder in
	 * `sessions/session-sheet.ts`, reading the same cached body this panel
	 * already holds rather than a fresh vault read. */
	private async copySessionSheet(): Promise<void> {
		const campaign = this.campaign;
		const session = this.session;
		if (!campaign || !session) return;
		if (!this.isBodyOf(session.path)) {
			new Notice("This session's note hasn't been read yet.");
			return;
		}

		const sheet = buildSessionSheet(campaign.name, session, this.bodyText, this.view.plugin.store?.packSays(campaign, "monstersName"));
		const copied = await tryFileOp(
			() => navigator.clipboard.writeText(sheet),
			"Couldn't copy the session sheet to the clipboard."
		);
		if (copied !== null) new Notice("Session sheet copied.");
	}

	// ---- Master list ----------------------------------------------------------

	private renderMasterList(): void {
		const masterListEl = this.masterListEl;
		if (!masterListEl) return;
		preserveFocus(masterListEl, () => this.drawMasterList(masterListEl));
	}

	/** In a narrow pane the steps are a strip that scrolls sideways. */
	private openStep(): string {
		return `${this.activeStepId} ${this.session?.path}`;
	}

	private scrollToActiveStep(): void {
		const masterListEl = this.masterListEl;
		const active = masterListEl?.querySelector<HTMLElement>(".strong-start-step-row.is-active");
		if (!masterListEl || !active) return;
		this.stripShows = this.openStep();
		const strip = masterListEl.getBoundingClientRect();
		const step = active.getBoundingClientRect();
		if (step.left < strip.left) masterListEl.scrollLeft -= strip.left - step.left;
		else if (step.right > strip.right) masterListEl.scrollLeft += step.right - strip.right;
	}

	private drawMasterList(masterListEl: HTMLElement): void {
		const scope = this.renderScopes.next("master");
		masterListEl.empty();
		const session = this.session;
		const campaign = this.campaign;
		if (!session || !campaign) return;

		const pcCount = this.view.plugin.store?.pcsOf(campaign.path).length ?? 0;

		for (const step of this.view.plugin.stepsOf(campaign)) {
			const isDone = session.stepsDone.includes(step.id);
			const auto = hasContent(step, session, this.bodyText, pcCount);
			const state: "done" | "auto" | "empty" = isDone ? "done" : auto ? "auto" : "empty";

			const row = masterListEl.createDiv({
				cls: `strong-start-step-row is-${state}${step.id === this.activeStepId ? " is-active" : ""}`,
				attr: { "data-key": `step-row-${step.id}` },
			});

			const circle = row.createEl("button", {
				cls: `strong-start-step-circle is-${state}`,
				attr: {
					type: "button",
					"aria-label": `${isDone ? "Unmark" : "Mark"} step ${step.number} done`,
					"data-key": `step-done-${step.id}`,
				},
				text: state === "done" ? "✓" : state === "auto" ? "◐" : "○",
			});
			scope.registerDomEvent(circle, "click", (evt) => {
				evt.stopPropagation();
				void this.toggleStepDone(step.id);
			});

			// A click anywhere on the row counts; the button is for the keyboard.
			const open = row.createEl("button", {
				cls: "strong-start-step-open",
				attr: { type: "button", "aria-current": String(step.id === this.activeStepId), "data-key": `step-open-${step.id}` },
			});
			open.createSpan({ cls: "strong-start-step-number", text: String(step.number) });
			open.createSpan({ cls: "strong-start-step-label", text: step.shortLabel });

			const summary = summaryFor(step, session, this.bodyText);
			if (summary) open.createSpan({ cls: "strong-start-step-summary", text: summary });

			scope.registerDomEvent(row, "click", () => {
				if (isPhone(this.view.app)) this.openPhoneDetail(step.id);
				else this.showStep(step.id);
			});
		}
	}

	private async toggleStepDone(stepId: string): Promise<void> {
		const session = this.session;
		if (!session) return;
		const isDone = session.stepsDone.includes(stepId);
		const toggle = (steps: readonly string[]): string[] => {
			const others = steps.filter((s) => s !== stepId);
			return isDone ? others : [...others, stepId];
		};
		await this.patchFrontmatterFor(session.path, (fm) => ({ ...fm, stepsDone: toggle(fm.stepsDone) }));
		this.maybeCelebrateLazyPrep(session.path, toggle(session.stepsDone));
		this.refreshChrome();
	}

	/** The under-30-minutes toast (docs/plan.md M13): fires once per session
	 * when the LAST step gets its manual ✓ inside the lazy window. Never
	 * guilts when over — past 30 minutes there's no toast at all. */
	private readonly lazyToastShownFor = new Set<string>();

	private maybeCelebrateLazyPrep(path: string, stepsDone: readonly string[]): void {
		if (stepsDone.length < STEPS.length) return;
		if (this.lazyToastShownFor.has(path)) return;
		const minutes = this.prepMinutes(path);
		if (minutes >= 30) return;
		this.lazyToastShownFor.add(path);
		new Notice(
			minutes < 1
				? "Prepped in under a minute. Suspiciously lazy — and proud of it."
				: `Prepped in ${minutes} minute${minutes === 1 ? "" : "s"}. Lazy, and proud of it.`
		);
	}

	// ---- Workspace --------------------------------------------------------

	/** Everything but rendered Markdown is there when this returns. */
	private async renderWorkspace(): Promise<void> {
		const workspaceEl = this.workspaceEl;
		if (!workspaceEl) return;
		// The editors about to go may hold keystrokes; saving them updates
		// `bodyText` at once, so the new ones start from what was typed.
		this.pending.flush();
		this.drafts.keep(workspaceEl);
		const session = this.session;
		// Another session was just picked and its note is still being read: the
		// redraw that follows shows this step.
		if (session && !this.isBodyOf(session.path)) {
			this.clearWorkspace();
			return;
		}
		const scope = this.renderScopes.next("workspace");
		this.workspaceScope = scope;
		workspaceEl.empty();
		const campaign = this.campaign;
		if (!session || !campaign) return;

		const scroll = `prep-${session.path}-${this.activeStepId}`;
		if (workspaceEl.getAttribute("data-scroll") !== scroll) workspaceEl.scrollTop = 0;
		workspaceEl.setAttribute("data-scroll", scroll);

		this.renderPhoneHeader(workspaceEl, scope);
		const ctx = this.buildStepContext(session, campaign, scope);
		let drawn: Promise<void> | undefined;
		switch (this.activeStepId) {
			case "characters":
				drawn = renderCharactersStep(workspaceEl, ctx);
				break;
			case "strong-start":
				renderStrongStartStep(workspaceEl, ctx);
				break;
			case "scenes":
				renderScenesStep(workspaceEl, ctx);
				break;
			case "secrets":
				renderSecretsStep(workspaceEl, ctx);
				break;
			case "locations":
				renderLocationsStep(workspaceEl, ctx);
				break;
			case "npcs":
				renderNpcsStep(workspaceEl, ctx);
				break;
			case "monsters":
				renderMonstersStep(workspaceEl, ctx);
				break;
			case "rewards":
				renderRewardsStep(workspaceEl, ctx);
				break;
		}
		this.drafts.putBack(workspaceEl);
		await Promise.all([drawn, this.renderCards(workspaceEl, campaign, scope)]);
	}

	/** Below the step: what the campaign's reference cards say about it. */
	private async renderCards(workspaceEl: HTMLElement, campaign: CampaignModel, scope: Component): Promise<void> {
		const place = CARD_PLACES.find((id) => id === this.activeStepId);
		const cards = place ? (this.view.plugin.store?.cardsOf(campaign, place) ?? []) : [];
		if (cards.length > 0) await this.cards.render(workspaceEl, scope, cards);
	}

	/** Phone drill-down back header (docs/plan.md M12) — CSS hides it on a
	 * tablet, where both panes are always visible. */
	private renderPhoneHeader(workspaceEl: HTMLElement, scope: Component): void {
		if (!isMobile(this.view.app)) return;
		const step = this.view.plugin.stepsOf(this.campaign).find((s) => s.id === this.activeStepId);
		const header = workspaceEl.createDiv({ cls: "strong-start-phone-back-header" });
		const backBtn = header.createEl("button", {
			cls: "strong-start-phone-back-button",
			attr: { "aria-label": "Back to steps", type: "button" },
		});
		setIcon(backBtn, "arrow-left");
		scope.registerDomEvent(backBtn, "click", () => this.closePhoneDetail());
		header.createSpan({
			cls: "strong-start-phone-back-title",
			text: step ? `${step.number} · ${step.shortLabel}` : "Step",
		});
	}

	/** Generic pass-through kept as an actual generic function (not an
	 * object-literal arrow) so TypeScript can unify its type parameter with
	 * `Component.registerDomEvent`'s own generic across the call — an inline
	 * arrow assigned contextually to `StepContext["registerDomEvent"]` widens
	 * the event-name type and needs a cast; this doesn't. Routes to the
	 * CURRENT workspace render's scope so each step re-render releases the
	 * previous render's listeners (and the DOM they pin) instead of stacking
	 * them on the view until it closes. */
	private registerDomEvent = <K extends keyof HTMLElementEventMap>(
		el: HTMLElement,
		type: K,
		cb: (evt: HTMLElementEventMap[K]) => void
	): void => {
		(this.workspaceScope ?? this.view).registerDomEvent(el, type, cb);
	};

	private buildStepContext(session: SessionModel, campaign: CampaignModel, scope: Component): StepContext {
		return {
			app: this.view.app,
			plugin: this.view.plugin,
			campaign,
			session,
			sessions: this.sessions,
			body: this.bodyText,
			prior: sessionBefore(this.sessions, session),
			otherNotes: this.otherNotes?.paths === this.pathsOfOtherNotes(session) ? this.otherNotes : null,
			scope,
			// Pinned to THIS render's session — see patchFrontmatterFor.
			patchFrontmatter: (mutate) => this.patchFrontmatterFor(session.path, mutate),
			patchLaterCopies: (id, change) => this.patchLaterCopies(session.path, id, change),
			writeSection: (heading, content) => this.writeSectionAt(session.path, heading, content),
			editSection: (heading, change) => this.editSectionAt(session.path, heading, change),
			openNote: (path) => this.openNote(path),
			registerDomEvent: this.registerDomEvent,
			registerDebounce: (d) => this.pending.add(d),
			registerSuggest: (s) => this.suggesters.push(s),
			requestSoftRefresh: () => this.refreshChrome(),
			requestRerender: () => preserveFocus(this.containerEl, () => this.renderWorkspace()),
		};
	}

	// ---- Persistence --------------------------------------------------------

	/**
	 * Both persistence paths are PINNED to the session path captured when the
	 * step context was built, never resolved from `this.session` at call time:
	 * a debounced write can fire after the GM switches sessions (the panel's
	 * async rebuild hasn't flushed/cancelled it yet), and resolving the target
	 * late wrote one session's prose into another session's note.
	 */
	private patchFrontmatterFor(path: string, mutate: (fm: SessionFm) => SessionFm): Promise<boolean> {
		// Shown at once, then applied to the note as it is on disk: the model
		// on screen can be behind it, and writing that back would undo whatever
		// landed in between.
		const open = this.session;
		if (open && this.isNoteAt(path, open.path)) this.session = { ...open, ...mutate(toSessionFm(open)) };
		this.unsavedPatches.push({ path, mutate, failed: false });
		return this.savePatches(path);
	}

	/** One save at a time: an edit that fails has to go in ahead of the next
	 * one, never after it. False if the note doesn't have the edits so far. */
	private savePatches(path: string): Promise<boolean> {
		for (const patch of this.unsavedIn(path)) patch.failed = false;
		const saved = this.patchQueue.then(() => this.saveUnsaved(path));
		this.patchQueue = saved;
		return this.pending.track(saved);
	}

	private async saveUnsaved(path: string): Promise<boolean> {
		const patches = this.unsavedIn(path);
		const isGone = !findNote(this.view.app, path);
		if (patches.length === 0) return !isGone; // the save before this one had them
		const forget = (): void => {
			this.unsavedPatches = this.unsavedPatches.filter((patch) => !patches.includes(patch));
		};
		if (isGone) {
			forget();
			new Notice("That session's note is gone, so your last change to it wasn't saved.");
			return false;
		}

		const saved = await tryFileOp(
			() => patchSession(this.view.app, path, (fm) => applyAll(patches, fm)),
			"Couldn't save that change — check the console for details."
		);
		if (saved === null) {
			for (const patch of patches) patch.failed = true;
			return false;
		}
		forget();
		this.sections.retry(path);
		return true;
	}

	private unsavedIn(path: string): SessionPatch[] {
		const now = currentPath(this.view.app, path);
		return this.unsavedPatches.filter((patch) => this.isNoteAt(patch.path, now));
	}

	/** The store's copy of a session, with the edits its note doesn't have yet.
	 * Without them the old text would be shown, and the next edit made on that. */
	private withUnsaved(session: SessionModel): SessionModel {
		return { ...session, ...applyAll(this.unsavedIn(session.path), toSessionFm(session)) };
	}

	private async patchLaterCopies(path: string, id: string, change: SecretChange): Promise<void> {
		const later = laterCopies(this.sessions, currentPath(this.view.app, path), id);
		await Promise.all(later.map((copy) => this.patchFrontmatterFor(copy, (fm) => ({ ...fm, secrets: change(fm.secrets, id) }))));
	}

	private async writeSectionAt(path: string, heading: string, content: string): Promise<void> {
		// The cached body first, and synchronously: body-only writes never
		// produce a store notification, so nothing else refreshes it before
		// the next renderWorkspace. A late flush for a previous session must
		// not touch the body of the one now on screen.
		if (this.isBodyOf(path)) this.bodyText = withSection(this.bodyText, heading, content);
		const saved = await this.sections.save(path, heading, content);
		if (saved !== null) this.retryFailed(path);
	}

	private async editSectionAt(path: string, heading: string, change: (section: string) => string | null): Promise<boolean> {
		// `change` has to see what was typed so far.
		await this.pending.readSettled(() => Promise.resolve());
		const saved = await this.pending.track(
			tryFileOp(
				() => updateNoteSection(this.view.app, path, heading, change),
				"Couldn't save that section — check the console for details."
			)
		);
		if (saved !== null) this.rebuildQueue.request();
		return saved !== null;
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
}

function applyAll(patches: readonly SessionPatch[], fm: SessionFm): SessionFm {
	return patches.reduce((model, patch) => patch.mutate(model), fm);
}

function hasContent(step: StepDef, session: SessionModel, body: string, pcCount: number): boolean {
	switch (step.storage) {
		case "roster":
			return pcCount > 0;
		case "section":
			return sectionContent(body, step.sectionHeading ?? "").length > 0;
		case "list-section":
			return rowCount(step, body) > 0;
		case "secrets":
			return session.secrets.some((s) => !s.archived);
		case "links":
			return step.fmKey !== undefined && session[step.fmKey].length > 0;
		default:
			return false;
	}
}

/** Without the lines that belong to a row. */
function rowCount(step: StepDef, body: string): number {
	const section = sectionContent(body, step.sectionHeading ?? "");
	if (step.id === "rewards") return rewardsIn(section).length;
	const { rows, malformed } = parseTaskBulletSection(section);
	// Such a list can be indented as a whole.
	return malformed ? parseBulletSection(section).rows.length : rows.length;
}

function summaryFor(step: StepDef, session: SessionModel, body: string): string | null {
	switch (step.storage) {
		case "list-section": {
			const count = rowCount(step, body);
			return count > 0 ? `(${count})` : null;
		}
		case "secrets": {
			const count = session.secrets.filter((s) => !s.archived).length;
			return `${count}/10`;
		}
		case "links": {
			if (step.fmKey === undefined) return null;
			const count = session[step.fmKey].length;
			return count > 0 ? `(${count})` : null;
		}
		default:
			return null;
	}
}
