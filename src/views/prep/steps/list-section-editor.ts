import { debounce, setIcon } from "obsidian";
import { sectionContent } from "../../../lib/sections";
import {
	parseBulletSection,
	parseTaskBulletSection,
	renderBulletRows,
	renderTaskBulletRows,
	type TaskRow,
} from "../../../sessions/bullet-list";
import { preserveFocus } from "../../../lib/focus-preserve";
import { mountRollChip, type RegisterDomEvent } from "../../roll-chip";
import type { RollResult } from "../../../tables/types";

/**
 * The plumbing this editor needs from its host — a narrower cut than the prep
 * board's `StepContext` so the Foundation sub-tab (campaign note, not a
 * session) can reuse it directly. `StepContext` satisfies this structurally;
 * prep step callers pass `{ ...ctx, notePath: ctx.session.path }`.
 */
export interface SectionEditorCtx {
	registerDomEvent: RegisterDomEvent;
	registerDebounce: (debouncer: { cancel(): void; run(): unknown }) => void;
	writeSection: (heading: string, content: string) => Promise<void>;
	openNote: (path: string) => Promise<void>;
	/** Vault path of the note being edited — only consulted by the malformed-
	 * section banner's "Open note" affordance. */
	notePath: string;
}

export interface ListSectionDiceOptions {
	tableId: string;
	sourceLabel: string;
	rollTable: (id: string) => RollResult | null;
}

export interface ListSectionOptions {
	/** Stable prefix for row `data-key`s, e.g. "scenes"/"rewards"/"truths". */
	stepId: string;
	/** Managed H2 heading this editor is bound to. */
	heading: string;
	placeholder: string;
	hint: string;
	/** Round-trip `- [ ]`/`- [x]` done flags. Without `withDoneToggle` the
	 * editor only edits row text and run mode owns toggling done. Defaults to
	 * false: Rewards has no done concept and stays on plain `-` bullets
	 * (docs/plan.md M6). */
	taskAware?: boolean;
	/** Per-row played/done toggle, so prep can mark scenes played after the
	 * fact (scene carry-over keys off it). Requires `taskAware`. Scenes only. */
	withDoneToggle?: boolean;
	/** Optional roll affordance shown beside any currently-empty row — the
	 * uniform suggestion chip (Insert/Reroll/×), never auto-filling
	 * (AGENTS.md "Rolls never auto-insert"). Foundation's Six truths editor
	 * uses this; Scenes/Rewards don't pass it. */
	dice?: ListSectionDiceOptions;
	/** Per-row detail editing (`TaskRow.detail` — the indented block run mode
	 * expands under a scene). Adds a toggle button per row opening an indented
	 * textarea. Requires `taskAware`; ignored otherwise. Scenes only —
	 * Rewards/Six truths have no detail concept. */
	withDetail?: boolean;
}

const ROW_INPUT_SELECTOR = ".strong-start-list-row-input";
const MOVE_UP = '[aria-label="Move up"]';
const MOVE_DOWN = '[aria-label="Move down"]';

/** Editing-surface row: `TaskRow` plus a transient open flag for the detail
 * textarea. The flag lives on the row (not an index set) so move/remove carry
 * it with the row; `renderTaskBulletRows` only reads text/done/detail, so it
 * never leaks into the note. */
interface EditorRow extends TaskRow {
	detailOpen?: boolean;
}

export interface ListSectionEditorHandle {
	/** Append a new row with `text` and commit — used by the Rewards step's
	 * "Roll treasure" chip (docs/plan.md M7), which inserts a generated
	 * one-liner directly rather than routing through a text input. Replaces a
	 * lone empty placeholder row instead of leaving a blank row above it. */
	addRow(text: string): void;
}

function parse(content: string, taskAware: boolean): { rows: TaskRow[]; malformed: boolean } {
	if (taskAware) return parseTaskBulletSection(content);
	const plain = parseBulletSection(content);
	return { rows: plain.rows.map((text) => ({ text, done: false })), malformed: plain.malformed };
}

function render(rows: readonly TaskRow[], taskAware: boolean): string {
	return taskAware ? renderTaskBulletRows(rows) : renderBulletRows(rows.map((row) => row.text));
}

/**
 * Shared one-line-row list editor bound to a managed body section — used by
 * the Scenes and Rewards prep steps and the Foundation sub-tab's Six truths
 * editor (only heading/copy/`taskAware`/`dice` differ). Keeps its own local
 * `rows` array as the editing surface's source of truth; writes through
 * `ctx.writeSection` on idle debounce and on blur, and never reads back
 * through a fresh body snapshot after a local edit (that would replay the
 * same staleness problem the store's self-write soft path exists to avoid).
 */
export function renderListSectionEditor(
	container: HTMLElement,
	ctx: SectionEditorCtx,
	body: string,
	options: ListSectionOptions
): ListSectionEditorHandle {
	const taskAware = options.taskAware ?? false;
	const withDetail = (options.withDetail ?? false) && taskAware;
	const withDoneToggle = (options.withDoneToggle ?? false) && taskAware;
	const parsed = parse(sectionContent(body, options.heading), taskAware);

	if (parsed.malformed) {
		renderMalformedBanner(container, ctx, options.heading);
		// No rows to append to — the banner's "Open note" is the only affordance.
		return { addRow: () => {} };
	}

	let rows: EditorRow[] = parsed.rows.length > 0 ? parsed.rows : [{ text: "", done: false }];

	const listEl = container.createDiv({ cls: "strong-start-list-rows" });
	if (options.hint.length > 0) container.createEl("p", { cls: "strong-start-hint", text: options.hint });

	const debouncedCommit = debounce(() => commit(), 800, true);
	ctx.registerDebounce(debouncedCommit);

	function commit(): void {
		void ctx.writeSection(options.heading, render(rows, taskAware));
	}

	/** Redraw, then put the focus on the first of `controls` that can be used in
	 * the row at `focusRow`. */
	function rebuildRows(focusRow?: number, ...controls: string[]): void {
		preserveFocus(listEl, drawRows);
		if (focusRow === undefined) return;
		const rowEl = listEl.querySelectorAll(".strong-start-list-row").item(focusRow);
		const usable = controls.map((selector) => rowEl?.querySelector<HTMLElement>(`${selector}:enabled`)).find((el) => el);
		usable?.focus();
	}

	/** By what it says, so that after an outside edit the focus isn't on
	 * another row's "Remove row". */
	function rowKey(index: number): string {
		const { text } = rows[index];
		const nth = rows.slice(0, index).filter((row) => row.text === text).length;
		return `${options.stepId}-${nth}-${text}`;
	}

	function drawRows(): void {
		listEl.empty();

		rows.forEach((row, index) => {
			const rowEl = listEl.createDiv({
				cls: `strong-start-list-row${withDoneToggle && row.done ? " is-done" : ""}`,
				attr: { "data-key": rowKey(index) },
			});
			if (withDoneToggle) {
				const doneBtn = rowEl.createEl("button", {
					cls: "strong-start-icon-button strong-start-list-row-done-toggle",
					attr: {
						"aria-label": row.done ? "Played — mark unplayed" : "Mark played",
						"aria-pressed": row.done ? "true" : "false",
						type: "button",
					},
				});
				setIcon(doneBtn, row.done ? "check-circle-2" : "circle");
				doneBtn.disabled = row.text.trim().length === 0;
				// Typing doesn't redraw the row. (Bubbles up here after the input's own handler.)
				ctx.registerDomEvent(rowEl, "input", () => {
					doneBtn.disabled = rows[index].text.trim().length === 0;
				});
				ctx.registerDomEvent(doneBtn, "click", () => {
					rows[index] = { ...rows[index], done: !rows[index].done };
					rebuildRows(index, ".strong-start-list-row-done-toggle");
					commit();
				});
			}
			const input = rowEl.createEl("input", {
				type: "text",
				cls: "strong-start-list-row-input",
				attr: { "data-key": `${options.stepId}-row-${index}`, placeholder: options.placeholder },
			});
			input.value = row.text;

			ctx.registerDomEvent(input, "input", () => {
				rows[index] = { ...rows[index], text: input.value };
				rowEl.setAttribute("data-key", rowKey(index));
				debouncedCommit();
			});
			ctx.registerDomEvent(input, "blur", () => debouncedCommit.run());
			ctx.registerDomEvent(input, "keydown", (evt) => {
				if (evt.isComposing) return; // Enter confirming an IME candidate must not commit
			if (evt.key !== "Enter") return;
				evt.preventDefault();
				rows.splice(index + 1, 0, { text: "", done: false });
				rebuildRows(index + 1, ROW_INPUT_SELECTOR);
				commit();
			});

			const controls = rowEl.createDiv({ cls: "strong-start-list-row-controls" });
			if (withDetail) {
				const detailBtn = controls.createEl("button", {
					cls: `strong-start-icon-button strong-start-list-row-detail-toggle${
						(row.detail ?? "").trim().length > 0 ? " has-detail" : ""
					}`,
					attr: {
						"aria-label": row.detailOpen ? "Hide scene detail" : "Edit scene detail",
						"aria-expanded": row.detailOpen ? "true" : "false",
						type: "button",
					},
				});
				setIcon(detailBtn, "text");
				ctx.registerDomEvent(detailBtn, "click", () => {
					rows[index] = { ...rows[index], detailOpen: !rows[index].detailOpen };
					rebuildRows(index, ".strong-start-list-row-detail-toggle");
				});
			}
			addIconButton(controls, "arrow-up", "Move up", index === 0, () => {
				[rows[index - 1], rows[index]] = [rows[index], rows[index - 1]];
				rebuildRows(index - 1, MOVE_UP, MOVE_DOWN);
				commit();
			});
			addIconButton(controls, "arrow-down", "Move down", index === rows.length - 1, () => {
				[rows[index], rows[index + 1]] = [rows[index + 1], rows[index]];
				rebuildRows(index + 1, MOVE_DOWN, MOVE_UP);
				commit();
			});
			addIconButton(controls, "x", "Remove row", false, (evt) => {
				rows.splice(index, 1);
				if (rows.length === 0) rows = [{ text: "", done: false }];
				// By keyboard, on to the next row. A tap would open a phone's keyboard.
				if (evt.detail === 0) rebuildRows(Math.min(index, rows.length - 1), ROW_INPUT_SELECTOR);
				else rebuildRows();
				commit();
			});

			if (options.dice && row.text.trim().length === 0) {
				renderRowDice(rowEl, options.dice, (text) => {
					rows[index] = { ...rows[index], text };
					rebuildRows();
					commit();
				});
			}

			if (withDetail && row.detailOpen) {
				const detailArea = listEl.createEl("textarea", {
					cls: "strong-start-list-row-detail",
					attr: {
						rows: "3",
						placeholder: "Detail shown in run mode — read-aloud, DCs, tactics…",
						"data-key": `${options.stepId}-detail-${index}`,
					},
				});
				detailArea.value = row.detail ?? "";
				ctx.registerDomEvent(detailArea, "input", () => {
					const value = detailArea.value;
					// "Cleared = deleted": whitespace-only detail drops the key.
					rows[index] = { ...rows[index], detail: value.trim().length > 0 ? value : undefined };
					debouncedCommit();
				});
				ctx.registerDomEvent(detailArea, "blur", () => debouncedCommit.run());
			}
		});
	}

	function addIconButton(
		controlsEl: HTMLElement,
		icon: string,
		label: string,
		disabled: boolean,
		onClick: (evt: MouseEvent) => void
	): void {
		const button = controlsEl.createEl("button", {
			cls: "strong-start-icon-button",
			attr: { "aria-label": label, type: "button" },
		});
		setIcon(button, icon);
		button.disabled = disabled;
		ctx.registerDomEvent(button, "click", onClick);
	}

	function renderRowDice(rowEl: HTMLElement, dice: ListSectionDiceOptions, onInsert: (text: string) => void): void {
		const chipMount = rowEl.createDiv({ cls: "strong-start-list-row-dice" });
		const rollBtn = rowEl.createEl("button", {
			cls: "strong-start-icon-button",
			attr: { "aria-label": "Roll for inspiration", type: "button" },
		});
		setIcon(rollBtn, "dices");
		ctx.registerDomEvent(rollBtn, "click", () => {
			mountRollChip({
				container: chipMount,
				sourceLabel: dice.sourceLabel,
				roll: () => dice.rollTable(dice.tableId),
				onInsert,
				registerDomEvent: ctx.registerDomEvent,
			});
		});
	}

	rebuildRows();

	return {
		addRow(text: string): void {
			const trimmed = text.trim();
			if (trimmed.length === 0) return;
			if (rows.length === 1 && rows[0].text.trim().length === 0) {
				rows = [{ text: trimmed, done: false }];
			} else {
				rows = [...rows, { text: trimmed, done: false }];
			}
			rebuildRows();
			commit();
		},
	};
}

function renderMalformedBanner(container: HTMLElement, ctx: SectionEditorCtx, heading: string): void {
	const banner = container.createDiv({ cls: "strong-start-malformed-banner" });
	banner.createSpan({
		text: `The ${heading} section was edited outside the board — open the note to fix it up by hand.`,
	});
	const openBtn = banner.createEl("button", { text: "Open note" });
	ctx.registerDomEvent(openBtn, "click", () => void ctx.openNote(ctx.notePath));
}
