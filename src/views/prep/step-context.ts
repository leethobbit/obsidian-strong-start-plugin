import type { App, Component } from "obsidian";
import type LazyCampaignPlugin from "../../../main";
import type { CampaignModel } from "../../campaigns/types";
import type { SessionModel } from "../../sessions/types";
import type { SessionFm } from "../../sessions/session-schema";
import type { SecretChange } from "../../sessions/session-files";

/** What a step shows from notes other than the session's own: "" if there is no
 * such note, null if it couldn't be read. */
export interface OtherNotes {
	/** The previous session's. */
	prior: string | null;
	campaign: string | null;
}

/**
 * Shared plumbing every step renderer (`steps/*.ts`) gets, kept small so each
 * step file stays focused on its one editor. `session`/`body` are snapshots
 * as of the last render — step renderers never mutate them in place, they
 * always go through `patchFrontmatter`/`writeSection` and keep their own
 * local row/chip state for anything that needs to redraw before the next
 * full render (see `steps/list-section-editor.ts` and `steps/chip-editor.ts`).
 */
export interface StepContext {
	app: App;
	plugin: LazyCampaignPlugin;
	campaign: CampaignModel;
	session: SessionModel;
	/** Every session belonging to `campaign` (newest first, per
	 * `CampaignStore.sessionsOf`) — the Secrets step's carry-over UI needs the
	 * full lineage, not just the open session, to tell carried ids from ones
	 * originating here and to compute carried-session counts. */
	sessions: readonly SessionModel[];
	/** The open session note's cached body text, for section-backed steps. */
	body: string;
	/** The session before this one. */
	prior: SessionModel | null;
	/** Null until they have been read; the step is drawn again when they are. */
	otherNotes: OtherNotes | null;

	/** Apply one edit to the session note's plugin data (`patchSession`).
	 * `mutate` runs on the model on screen, then on the note as it is on disk,
	 * and again if that save failed and is retried. So derive the result from
	 * its argument (add this link), never return a copy held elsewhere, and
	 * make applying it twice the same as applying it once. Resolves to false
	 * when the save failed (the Notice has been shown). */
	patchFrontmatter: (mutate: (fm: SessionFm) => SessionFm) => Promise<boolean>;

	/** Apply `change` to the copies of secret `id` in the sessions after this
	 * one. The latest copy decides a secret's state, so retiring it here alone
	 * wouldn't stick. */
	patchLaterCopies: (id: string, change: SecretChange) => Promise<void>;

	/** Write one managed body section through `sections.ts` + `vault.process`,
	 * diff-guarded and self-write-marked. Callers debounce/blur-flush their
	 * own idle timers before calling this — it always writes immediately. */
	writeSection: (heading: string, content: string) => Promise<void>;

	/** Change one section from what it says in the note at that moment, then
	 * redraw the step. For adding to a section without typing in its editor:
	 * an editor may have been replaced by the time there is something to add.
	 * `change` returns null to leave the note alone. Resolves to false when the
	 * save failed (the Notice has been shown). */
	editSection: (heading: string, change: (section: string) => string | null) => Promise<boolean>;

	/** Open a note in a new tab — shared by roster rows, chip links, and the
	 * malformed-section banner's "Open note" affordance. */
	openNote: (path: string) => Promise<void>;

	/** Unloaded at the step's next redraw: for rendered Markdown and the like. */
	scope: Component;

	/** Register a DOM listener through the host view's `Component` lifecycle
	 * (never bare `addEventListener`) so it's torn down with the view. */
	registerDomEvent: <K extends keyof HTMLElementEventMap>(
		el: HTMLElement,
		type: K,
		cb: (evt: HTMLElementEventMap[K]) => void
	) => void;

	/** Track a `Debouncer` (from `obsidian`'s `debounce()`) so the panel can
	 * FLUSH it (run, not drop — a pending call holds real keystrokes) before
	 * the next full rebuild instead of leaving a stray timer pointed at
	 * detached DOM. Writes are pinned to their session path, so a late flush
	 * can never land on the wrong note. */
	registerDebounce: (debouncer: { cancel(): void; run(): unknown }) => void;

	/** Track an `AbstractInputSuggest`-family popover so the panel can close
	 * it before the next full rebuild (leak-prevention, see
	 * ~/.claude/docs/obsidian-plugin/ui-recipes.md). */
	registerSuggest: (suggest: { close(): void }) => void;

	/** Cheap refresh of the master-list state circles/summaries and toolbar
	 * progress text after a local edit — never rebuilds the active step's own
	 * workspace DOM (the self-write "soft path"). */
	requestSoftRefresh: () => void;

	/** Full, focus-preserving rebuild of the master list + active step
	 * workspace — used after edits that change what the master list or other
	 * steps should show (e.g. creating a note, adding/removing a row). */
	requestRerender: () => void;
}
