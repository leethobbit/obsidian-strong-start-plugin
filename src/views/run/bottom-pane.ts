// Obsidian glue — run mode's bottom Log/Notes pane (run-screen redesign).
// The write-only log bar grows into a collapsible pane: a visible rolling
// `## Log` history above the existing append-only input, and a free-form
// `## Notes` scratchpad textarea — the panel's second (and last) editable
// surface, a deliberate amendment to M6's "no editable text except log".
// Collapsed, it is exactly the old one-line bar plus an expand chevron.
//
// DOM is built once per full rebuild; open/tab flips only toggle CSS classes,
// so uncommitted textarea keystrokes survive them. Notes writes are pinned to
// the session path captured at mount and chained through one in-flight
// promise, so the panel's flush-before-reread (`flushDebouncers`) can await
// a blur-started commit — not just a still-pending debounce timer.

import { debounce, setIcon } from "obsidian";
import { parseBulletSection } from "../../sessions/bullet-list";
import { handBack } from "../../lib/focus-preserve";
import { sectionContent } from "../../lib/sections";
import { formatClockTime } from "../../lib/format-elapsed";
import { markChosen } from "../panel-kit";
import type { RegisterDomEvent } from "../roll-chip";

export type BottomTab = "log" | "notes";

export interface BottomPaneHost {
	registerDomEvent: RegisterDomEvent;
	/** Flushed (awaited) by the run panel before every body re-read, and on
	 * teardown — the flush-don't-drop contract `prep-panel.ts` documents. */
	registerDebounce(debouncer: { cancel(): void; run(): unknown }): void;
	/** Resolves false when the vault write failed — the pane rolls back its
	 * optimistic history row and hands the text back to the input. */
	appendLog(path: string, text: string): Promise<boolean>;
	writeSectionAt(path: string, heading: string, content: string): Promise<void>;
	paneState(): { open: boolean; tab: BottomTab };
	setPaneState(next: Partial<{ open: boolean; tab: BottomTab }>): void;
	/** The half-typed log line of the open session, kept across redraws. */
	logDraft(): string;
	setLogDraft(path: string, text: string): void;
}

const LOG_TIME_RE = /^(\d{1,2}:\d{2})\s+(.*)$/;

export function mountBottomPane(pane: HTMLElement, host: BottomPaneHost, sessionPath: string, bodyText: string): void {
	pane.addClass("strong-start-run-bottom");

	// ---- Tabs row (visible while open) ----
	const tabsRow = pane.createDiv({ cls: "strong-start-tables-subtabs strong-start-run-bottom-tabs" });
	const logTabBtn = tabsRow.createEl("button", { cls: "strong-start-tables-subtab", text: "Log", attr: { type: "button" } });
	const notesTabBtn = tabsRow.createEl("button", { cls: "strong-start-tables-subtab", text: "Notes", attr: { type: "button" } });
	const collapseBtn = tabsRow.createEl("button", {
		cls: "strong-start-run-icon-button strong-start-run-bottom-collapse",
		attr: { "aria-label": "Collapse log and notes", type: "button" },
	});
	setIcon(collapseBtn, "chevron-down");

	// ---- Body: log history / notes textarea ----
	const body = pane.createDiv({ cls: "strong-start-run-bottom-body" });
	const history = body.createDiv({
		cls: "strong-start-run-log-history",
		attr: { "data-scroll": `run-log-${sessionPath}`, "data-scroll-end": "" },
	});
	let emptyRow: HTMLElement | null = null;
	const appendHistoryRow = (text: string): HTMLElement => {
		emptyRow?.remove();
		emptyRow = null;
		const row = history.createDiv({ cls: "strong-start-run-log-row" });
		const match = LOG_TIME_RE.exec(text);
		if (match) {
			row.createSpan({ cls: "strong-start-run-log-time", text: match[1] });
			row.createSpan({ text: match[2] });
		} else {
			row.setText(text);
		}
		return row;
	};
	const logRows = parseBulletSection(sectionContent(bodyText, "Log")).rows;
	if (logRows.length === 0) {
		emptyRow = history.createDiv({ cls: "strong-start-run-log-row strong-start-empty-state", text: "Nothing logged yet." });
	} else {
		for (const row of logRows) appendHistoryRow(row);
	}
	const scrollToLatest = (): void => {
		history.scrollTop = history.scrollHeight;
	};

	const notesArea = body.createEl("textarea", {
		cls: "strong-start-run-notes-input",
		attr: { rows: "6", placeholder: "Session notes…", "data-key": "run-notes", "data-scroll": `run-notes-${sessionPath}` },
	});
	notesArea.value = sectionContent(bodyText, "Notes");

	// Pinned: `pinnedPath` never follows a session switch.
	const pinnedPath = sessionPath;
	const debouncedCommit = debounce(() => void host.writeSectionAt(pinnedPath, "Notes", notesArea.value), 800, true);
	host.registerDebounce(debouncedCommit);
	host.registerDomEvent(notesArea, "input", () => debouncedCommit());
	host.registerDomEvent(notesArea, "blur", () => debouncedCommit.run());

	// ---- Input row (log input + expand chevron) ----
	const inputRow = pane.createDiv({ cls: "strong-start-run-bottom-inputrow" });
	const input = inputRow.createEl("input", {
		type: "text",
		cls: "strong-start-run-log-input",
		attr: { placeholder: "Log a note…", "data-key": "run-log-input" },
	});
	input.value = host.logDraft();
	host.registerDomEvent(input, "input", () => host.setLogDraft(sessionPath, input.value));
	host.registerDomEvent(input, "keydown", (evt) => {
		if (evt.isComposing) return; // Enter confirming an IME candidate must not commit
		if (evt.key !== "Enter") return;
		evt.preventDefault();
		const text = input.value.trim();
		if (text.length === 0) return;
		input.value = "";
		host.setLogDraft(sessionPath, "");
		// Optimistic: the panel's self-write soft path never re-reads the
		// body, so the pane owns its history rows between full rebuilds. On a
		// failed write, roll the row back and hand the text back — otherwise
		// the pane shows an entry that isn't on disk and the typed text is
		// unrecoverable (the Notice has already said why).
		const row = appendHistoryRow(`${formatClockTime(new Date())} ${text}`);
		scrollToLatest();
		void host.appendLog(sessionPath, text).then((ok) => {
			if (!ok) {
				row.remove();
				handBack(input, text);
				host.setLogDraft(sessionPath, input.value);
			}
			input.focus();
		});
	});
	const expandBtn = inputRow.createEl("button", {
		cls: "strong-start-run-icon-button strong-start-run-bottom-expand",
		attr: { "aria-label": "Show log and notes", type: "button" },
	});
	setIcon(expandBtn, "chevron-up");

	// ---- Open/tab state (persisted device preference, like runTextSize) ----
	const applyState = (): void => {
		const state = host.paneState();
		pane.toggleClass("is-open", state.open);
		pane.toggleClass("is-tab-log", state.tab === "log");
		pane.toggleClass("is-tab-notes", state.tab === "notes");
		markChosen(logTabBtn, state.tab === "log");
		markChosen(notesTabBtn, state.tab === "notes");
		// scrollHeight is 0 while the history is hidden — re-anchor whenever
		// it becomes visible.
		if (state.open && state.tab === "log") scrollToLatest();
	};
	host.registerDomEvent(logTabBtn, "click", () => {
		host.setPaneState({ tab: "log" });
		applyState();
	});
	host.registerDomEvent(notesTabBtn, "click", () => {
		host.setPaneState({ tab: "notes" });
		applyState();
	});
	// Each hides the button that was just pressed.
	host.registerDomEvent(collapseBtn, "click", () => {
		host.setPaneState({ open: false });
		applyState();
		expandBtn.focus();
	});
	host.registerDomEvent(expandBtn, "click", () => {
		host.setPaneState({ open: true });
		applyState();
		collapseBtn.focus();
	});
	applyState();
}
